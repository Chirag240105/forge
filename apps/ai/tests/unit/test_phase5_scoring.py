from decimal import Decimal
import pytest

from app.synthesis.report_builder import compute_weighted_bid_scores


def test_weighted_scoring_validates_weights_and_caps_incomplete_or_non_compliant():
    with pytest.raises(ValueError, match="sum to 1.0"):
        compute_weighted_bid_scores([], {"price": Decimal("0.5"), "compliance": Decimal("0.2")})

    criteria = {"price": Decimal("0.4"), "compliance": Decimal("0.4"), "delivery": Decimal("0.2")}
    bids = [
        {
            "vendorId": "v-sound",
            "isIncomplete": False,
            "hasCriticalNonCompliance": False,
            "scores": {"price": 80, "compliance": 95, "delivery": 90},
        },
        {
            "vendorId": "v-incomplete",
            "isIncomplete": True,
            "hasCriticalNonCompliance": False,
            "scores": {"price": 100, "compliance": 100, "delivery": 100},
        },
    ]
    ranked = compute_weighted_bid_scores(bids, criteria)
    assert ranked[0]["vendorId"] == "v-sound"
    assert ranked[0]["finalScore"] == "88.00"
    assert ranked[0]["capped"] is False

    assert ranked[1]["vendorId"] == "v-incomplete"
    assert ranked[1]["capped"] is True
    assert ranked[1]["finalScore"] == "49.99"
