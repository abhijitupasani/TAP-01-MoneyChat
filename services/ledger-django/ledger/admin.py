from django.contrib import admin

from .models import (
    AuditLog,
    ChatMessage,
    Contact,
    Group,
    GroupMember,
    IOU,
    Profile,
    SecuritySetting,
    Settlement,
    Split,
    SplitParticipant,
    Transaction,
    Wallet,
)


@admin.register(Profile)
class ProfileAdmin(admin.ModelAdmin):
    list_display = ("user_id", "display_name", "email", "currency", "opening_balance_paise", "onboarded")
    search_fields = ("display_name", "email", "user_id")


@admin.register(Wallet)
class WalletAdmin(admin.ModelAdmin):
    list_display = ("name", "kind", "user_id", "is_default")
    list_filter = ("kind", "is_default")


@admin.register(Transaction)
class TransactionAdmin(admin.ModelAdmin):
    list_display = ("description", "type", "category", "amount_paise", "is_reversed", "occurred_at")
    list_filter = ("type", "category", "is_reversed")
    search_fields = ("description", "user_id")


@admin.register(Split)
class SplitAdmin(admin.ModelAdmin):
    list_display = ("description", "category", "total_amount_paise", "split_mode", "is_reversed", "created_at")
    list_filter = ("split_mode", "is_reversed")
    search_fields = ("description", "share_token")


@admin.register(IOU)
class IOUAdmin(admin.ModelAdmin):
    list_display = ("counterparty_name", "direction", "amount_paise", "settled_paise", "status", "created_at")
    list_filter = ("direction", "status")


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("action", "entity_type", "user_id", "created_at")
    list_filter = ("action", "entity_type")
    readonly_fields = ("id", "user_id", "action", "entity_type", "entity_id", "metadata", "created_at")


admin.site.register([Contact, Group, GroupMember, ChatMessage, SplitParticipant, Settlement, SecuritySetting])
