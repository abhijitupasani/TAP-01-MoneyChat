from django.urls import path

from .views import PinCreateView, PinStatusView, PinVerifyView

urlpatterns = [
    path("pin/status", PinStatusView.as_view(), name="security-pin-status"),
    path("pin/create", PinCreateView.as_view(), name="security-pin-create"),
    path("pin/verify", PinVerifyView.as_view(), name="security-pin-verify"),
]
