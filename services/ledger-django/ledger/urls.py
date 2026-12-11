from django.urls import path

from .views import (
    EditLastView,
    IOUView,
    ProfileOnboardingView,
    SettleView,
    SplitClaimView,
    SplitSharePublicView,
    SplitsView,
    SummaryView,
    TransactionsBatchView,
    UndoView,
)

urlpatterns = [
    path("profile", ProfileOnboardingView.as_view(), name="ledger-profile"),
    path("transactions/batch", TransactionsBatchView.as_view(), name="ledger-transactions-batch"),
    path("splits", SplitsView.as_view(), name="ledger-splits"),
    path("splits/share/<str:token>", SplitSharePublicView.as_view(), name="ledger-split-share"),
    path("splits/claim/<str:token>", SplitClaimView.as_view(), name="ledger-split-claim"),
    path("ious", IOUView.as_view(), name="ledger-ious"),
    path("settle", SettleView.as_view(), name="ledger-settle"),
    path("undo", UndoView.as_view(), name="ledger-undo"),
    path("edit-last", EditLastView.as_view(), name="ledger-edit-last"),
    path("summary", SummaryView.as_view(), name="ledger-summary"),
]
