"""The model may only read and quote. These tests give it bad answers and check they are caught."""
from app.agents.base import AgentExecutionContext
from app.agents.specification_compliance.agent import SpecificationComplianceAgent
from app.agents.specification_compliance.extraction import quantities
from app.domain.contracts import AuthorizedDocumentInput, PlannedTask
from app.domain.enums import AgentType, AssessmentType, EvidenceSourceType
from app.llm.interfaces import LLMUsage, TokenBudgetTracker
from app.llm.providers.mock_provider import MockLLMProvider
from app.verification.verifier import verify_agent_results

SPEC = "Chilled water pump\nFlow rate shall be not less than 120 L/s\nMotor rating: 22 kW maximum"


def _doc(doc_id, kind, text, vendor=None, page=1):
    return AuthorizedDocumentInput(
        documentId=doc_id, documentVersionId=f"{doc_id}-v1", name=f"{doc_id}.pdf",
        documentType=kind, vendorId=vendor, pages=[{"page": page, "section": "Data", "text": text}],
    )


class FakeModel(MockLLMProvider):
    provider_name = "fake"

    def __init__(self, requirements, offers=None, error=None):
        super().__init__("fake-model")
        self._answers = {"RequirementList": {"requirements": requirements}, "OfferList": {"offers": offers or []}}
        self._error = error

    async def generate_structured(self, system_prompt, user_prompt, response_model, temperature=None, max_tokens=None):
        if self._error:
            raise self._error
        usage = LLMUsage(provider="fake", model="fake-model-1", input_tokens=100, output_tokens=20)
        return response_model.model_validate(self._answers[response_model.__name__]), usage


FLOW = {"name": "Flow rate", "comparator": "min", "value": "120", "unit": "L/s",
        "quote": "Flow rate shall be not less than 120 L/s"}
MOTOR = {"name": "Motor rating", "comparator": "max", "value": 22, "unit": "kW",
         "quote": "Motor rating: 22 kW maximum"}


async def _run(llm, vendor_text, spec_text=SPEC):
    docs = [_doc("spec", "TECHNICAL_SPECIFICATION", spec_text),
            _doc("bid", "BID_SUBMISSION", vendor_text, vendor="v1", page=3)]
    ctx = AgentExecutionContext(
        organization_id="o", project_id="p", package_id="k", objective_id="b", execution_id="e",
        raw_request="Check compliance", package_context={}, documents=docs, bids=[], llm=llm,
        budget_tracker=TokenBudgetTracker(max_tokens=10_000, max_cost_usd=1.0),
    )
    task = PlannedTask(taskKey="t", agentType=AgentType.SPECIFICATION_COMPLIANCE, description="d")
    result = await SpecificationComplianceAgent().execute(task, ctx)
    return result, docs, {f.subject.split(" \u2014 ")[0]: f for f in result.findings}


async def test_unseen_equipment_is_compared_in_code_with_checked_quotes():
    offers = [
        {"requirementId": 0, "value": "110", "unit": "L/s", "quote": "Duty flow 110 L/s"},
        {"requirementId": 1, "value": "18500", "unit": "W", "quote": "Motor 18500 W"},
    ]
    result, _, found = await _run(FakeModel([FLOW, MOTOR], offers), "Duty flow 110 L/s\nMotor 18500 W")
    assert found["Flow rate"].assessment == AssessmentType.NON_COMPLIANT
    assert found["Motor rating"].assessment == AssessmentType.COMPLIANT  # 18500 W is under 22 kW
    assert found["Flow rate"].evidence[1].page == 3
    assert result.executionMetadata.model == "fake-model-1"
    assert result.executionMetadata.inputTokens == 200


async def test_invented_quote_or_value_never_becomes_a_finding():
    invented_quote = {"requirementId": 0, "value": "130", "unit": "L/s", "quote": "Flow 130 L/s guaranteed"}
    invented_value = {"requirementId": 1, "value": "15", "unit": "kW", "quote": "Motor 30 kW"}
    _, _, found = await _run(FakeModel([FLOW, MOTOR], [invented_quote, invented_value]), "Motor 30 kW")
    for finding in found.values():
        assert finding.assessment == AssessmentType.UNKNOWN
        assert finding.requiresHumanReview
        assert [e.documentId for e in finding.evidence] == ["spec"]


async def test_wrong_unit_is_not_accepted():
    offer = {"requirementId": 1, "value": "20", "unit": "W", "quote": "Motor 20 kW"}
    _, _, found = await _run(FakeModel([FLOW, MOTOR], [offer]), "Motor 20 kW")
    assert found["Motor rating"].assessment == AssessmentType.UNKNOWN


async def test_failed_model_call_falls_back_to_rules_and_says_so():
    spec = "Rated voltage: 480 V"
    result, _, found = await _run(FakeModel([], error=TimeoutError()), "Rated voltage: 480 V", spec)
    assert found["Rated Voltage"].assessment == AssessmentType.COMPLIANT
    assert any("Model reading was not used" in w for w in result.warnings)
    assert result.executionMetadata.provider == "deterministic"


async def test_verifier_downgrades_a_quote_that_is_not_in_the_document():
    offer = {"requirementId": 0, "value": "125", "unit": "L/s", "quote": "Duty flow 125 L/s"}
    result, docs, found = await _run(FakeModel([FLOW], [offer]), "Duty flow 125 L/s")
    finding = found["Flow rate"]
    for evidence in finding.evidence:
        evidence.excerpt = "This sentence is nowhere in either document"
    summary = verify_agent_results([result], docs)
    assert summary.rejected_count == 1
    assert finding.assessment == AssessmentType.UNKNOWN
    assert all(e.sourceType == EvidenceSourceType.DERIVED for e in finding.evidence)


# A pass must not hide conditions on the same specification line that the offer never states.
VOLTAGE_SPEC = "Switchgear\nRated voltage: 480 V, 3 phase, 60 Hz"
VOLTAGE = {"name": "Rated voltage", "comparator": "equal", "value": "480", "unit": "V",
           "quote": "Rated voltage: 480 V"}  # a short quote: the whole line still counts
OFFER = {"requirementId": 0, "value": "480", "unit": "V", "quote": "Rated voltage: 480 V"}


async def _voltage(requirements, offers, vendor_text):
    _, _, found = await _run(FakeModel(requirements, offers), vendor_text, VOLTAGE_SPEC)
    return found


async def test_offer_that_omits_phase_and_frequency_is_not_a_pass():
    found = await _voltage([VOLTAGE], [OFFER], "Rated voltage: 480 V")
    finding = found["Rated voltage"]
    assert finding.assessment == AssessmentType.UNKNOWN
    assert finding.requiresHumanReview
    assert "3 phase" in finding.claim and "60 Hz" in finding.claim


async def test_offer_that_states_everything_passes_even_with_a_short_quote():
    found = await _voltage([VOLTAGE], [OFFER], "Rated voltage: 480 V, 3 phase, 60 Hz")
    assert found["Rated voltage"].assessment == AssessmentType.COMPLIANT


async def test_quantities_checked_as_their_own_requirement_are_not_asked_twice():
    phases = {"name": "Phases", "comparator": "equal", "value": "3", "unit": "phase",
              "quote": "480 V, 3 phase, 60 Hz"}
    frequency = {"name": "Frequency", "comparator": "equal", "value": "60", "unit": "Hz",
                 "quote": "480 V, 3 phase, 60 Hz"}
    found = await _voltage([VOLTAGE, phases, frequency], [OFFER], "Rated voltage: 480 V")
    assert found["Rated voltage"].assessment == AssessmentType.COMPLIANT
    assert found["Phases"].assessment == AssessmentType.UNKNOWN
    assert found["Frequency"].assessment == AssessmentType.UNKNOWN


def test_quantities_ignore_spelling_and_unit_scale():
    assert quantities("0.48 kV, 3-phase, 60HZ").keys() == quantities("480 V, 3 phase, 60 Hz").keys()
    assert not quantities("NEMA 1 indoor, section 2.1 ratings")


async def test_a_failure_stays_a_failure():
    offer = {**OFFER, "value": "415", "quote": "Rated voltage: 415 V"}
    found = await _voltage([VOLTAGE], [offer], "Rated voltage: 415 V")
    assert found["Rated voltage"].assessment == AssessmentType.NON_COMPLIANT


async def test_the_fallback_rules_apply_the_same_check():
    _, _, found = await _run(FakeModel([], error=TimeoutError()), "Rated voltage: 480 V", VOLTAGE_SPEC)
    assert found["Rated Voltage"].assessment == AssessmentType.UNKNOWN


# The model may report a list of ratings as one text value on either side. Same verdict either way.
LISTED = {"name": "Rated voltage", "comparator": "text", "value": "480 V, 3 phase, 60 Hz", "unit": "",
          "quote": "Rated voltage: 480 V, 3 phase, 60 Hz"}
FULL_LINE = "Rated voltage: 480 V, 3 phase, 60 Hz"
LISTED_OFFER = {"requirementId": 0, "value": "480 V, 3 phase, 60 Hz", "unit": "", "quote": FULL_LINE}


async def test_every_way_of_reading_a_complete_offer_agrees():
    for requirement in (VOLTAGE, LISTED):
        for offer in (OFFER, LISTED_OFFER):
            found = await _voltage([requirement], [offer], FULL_LINE)
            assert found["Rated voltage"].assessment == AssessmentType.COMPLIANT, (requirement, offer)


async def test_every_way_of_reading_an_incomplete_offer_agrees():
    for requirement in (VOLTAGE, LISTED):
        found = await _voltage([requirement], [OFFER], "Rated voltage: 480 V")
        assert found["Rated voltage"].assessment == AssessmentType.UNKNOWN
        assert "60 Hz" in found["Rated voltage"].claim


async def test_a_choice_of_ratings_is_not_reduced_to_its_first():
    spec = "Switchgear\nSupply: 230 V or 400 V"
    choice = {"name": "Supply", "comparator": "text", "value": "230 V or 400 V", "unit": "",
              "quote": "Supply: 230 V or 400 V"}
    offer = {"requirementId": 0, "value": "400", "unit": "V", "quote": "Supply: 400 V"}
    _, _, found = await _run(FakeModel([choice], [offer]), "Supply: 400 V", spec)
    assert found["Supply"].assessment == AssessmentType.UNKNOWN
