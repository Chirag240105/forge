from app.agents.base import SpecialistAgent
from app.agents.bid_analysis.agent import BidAnalysisAgent
from app.agents.delivery_risk.agent import DeliveryRiskAgent
from app.agents.document_intelligence.agent import DocumentIntelligenceAgent
from app.agents.product_discovery.agent import ProductDiscoveryAgent
from app.agents.specification_compliance.agent import SpecificationComplianceAgent
from app.agents.vendor_intelligence.agent import VendorIntelligenceAgent
from app.domain.enums import AgentType

_REGISTRY: dict[AgentType, SpecialistAgent] = {
    AgentType.DOCUMENT_INTELLIGENCE: DocumentIntelligenceAgent(),
    AgentType.BID_ANALYSIS: BidAnalysisAgent(),
    AgentType.SPECIFICATION_COMPLIANCE: SpecificationComplianceAgent(),
    AgentType.VENDOR_INTELLIGENCE: VendorIntelligenceAgent(),
    AgentType.DELIVERY_RISK: DeliveryRiskAgent(),
    AgentType.PRODUCT_DISCOVERY: ProductDiscoveryAgent(),
}


def get_agent(agent_type: AgentType) -> SpecialistAgent:
    agent = _REGISTRY.get(agent_type)
    if agent is None:
        raise ValueError(f"No specialist agent registered for {agent_type}")
    return agent
