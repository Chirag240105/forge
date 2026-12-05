"""A pass must not hide conditions on the same specification line that the offer never states."""
from app.agents.specification_compliance.extraction import quantities
from app.domain.enums import AssessmentType
from tests.unit.test_model_extraction import FakeModel, _run

SPEC = "Switchgear\nRated voltage: 480 V, 3 phase, 60 Hz"
VOLTAGE = {"name": "Rated voltage", "comparator": "equal", "value": "480", "unit": "V",
           "quote": "Rated voltage: 480 V"}  # a short quote: the whole line still counts
OFFER = {"requirementId": 0, "value": "480", "unit": "V", "quote": "Rated voltage: 480 V"}


async def _voltage(requirements, offers, vendor_text):
    _, _, found = await _run(FakeModel(requirements, offers), vendor_text, SPEC)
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
    _, _, found = await _run(FakeModel([], error=TimeoutError()), "Rated voltage: 480 V", SPEC)
    assert found["Rated Voltage"].assessment == AssessmentType.UNKNOWN
