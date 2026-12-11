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

handler404 = "config.exceptions.json_404_handler"
handler500 = "config.exceptions.json_500_handler"
