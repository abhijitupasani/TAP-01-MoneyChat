import logging

from django.db import DatabaseError
from django.http import JsonResponse
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import exception_handler

logger = logging.getLogger(__name__)


def custom_drf_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is not None:
        return response

    logger.exception("Unhandled DRF error in %s", context.get("view"))
    if isinstance(exc, DatabaseError):
        return Response(
            {"error": f"Database error: {str(exc).splitlines()[0]}"},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )
    return Response(
        {"error": "Unexpected server error."},
        status=status.HTTP_500_INTERNAL_SERVER_ERROR,
    )


def json_500_handler(_request):
    return JsonResponse({"error": "Unexpected server error."}, status=500)


def json_404_handler(_request, _exception=None):
    return JsonResponse({"error": "Endpoint not found."}, status=404)
