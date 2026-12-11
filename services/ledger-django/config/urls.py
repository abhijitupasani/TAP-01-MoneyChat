from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path


def healthz(_request):
    return JsonResponse({"status": "ok", "service": "ledger-django"})


urlpatterns = [
    path("healthz", healthz),
    path("admin/", admin.site.urls),
    path("ledger/", include("ledger.urls")),
    path("security/", include("security.urls")),
]
