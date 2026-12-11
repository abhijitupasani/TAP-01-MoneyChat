import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone as dj_timezone

MANAGED = settings.MANAGED_MODELS


class Profile(models.Model):
    user_id = models.UUIDField(primary_key=True)
    display_name = models.TextField(default="", blank=True)
    email = models.TextField(default="", blank=True)
    currency = models.CharField(max_length=8, default="INR")
    currency_symbol = models.CharField(max_length=8, default="₹")
    timezone = models.CharField(max_length=64, default="Asia/Kolkata")
    opening_balance_paise = models.BigIntegerField(default=0)
    onboarded = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=dj_timezone.now)
    updated_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "profiles"
        managed = MANAGED


class Wallet(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    user_id = models.UUIDField()
    name = models.TextField()
    kind = models.CharField(max_length=16, default="other")
    opening_balance_paise = models.BigIntegerField(default=0)
    is_default = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "wallets"
        managed = MANAGED


class SecuritySetting(models.Model):
    user_id = models.UUIDField(primary_key=True)
    pin_hash = models.TextField()
    pin_failed_attempts = models.IntegerField(default=0)
    pin_locked_until = models.DateTimeField(null=True, blank=True)
    unlock_duration_seconds = models.IntegerField(default=120)
    updated_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "security_settings"
        managed = MANAGED


class Contact(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    owner_user_id = models.UUIDField()
    name = models.TextField()
    email = models.TextField(null=True, blank=True)
    linked_user_id = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "contacts"
        managed = MANAGED


class Group(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    created_by = models.UUIDField()
    name = models.TextField()
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "groups"
        managed = MANAGED


class GroupMember(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    group = models.ForeignKey(Group, on_delete=models.CASCADE, related_name="members")
    user_id = models.UUIDField(null=True, blank=True)
    contact = models.ForeignKey(Contact, null=True, blank=True, on_delete=models.CASCADE)
    display_name = models.TextField()
    role = models.CharField(max_length=16, default="member")
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "group_members"
        managed = MANAGED


class ChatMessage(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    user_id = models.UUIDField()
    group = models.ForeignKey(Group, null=True, blank=True, on_delete=models.CASCADE)
    sender = models.CharField(max_length=16)
    content = models.TextField()
    card_type = models.CharField(max_length=64, null=True, blank=True)
    card_payload = models.JSONField(default=dict)
    client_message_id = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "chat_messages"
        managed = MANAGED


class Split(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    created_by = models.UUIDField()
    group = models.ForeignKey(Group, null=True, blank=True, on_delete=models.SET_NULL)
    description = models.TextField()
    category = models.CharField(max_length=64, default="Other")
    total_amount_paise = models.BigIntegerField()
    split_mode = models.CharField(max_length=16, default="equal")
    share_token = models.CharField(max_length=64, unique=True)
    occurred_at = models.DateTimeField(default=dj_timezone.now)
    is_reversed = models.BooleanField(default=False)
    idempotency_key = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "splits"
        managed = MANAGED


class SplitParticipant(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    split = models.ForeignKey(Split, on_delete=models.CASCADE, related_name="participants")
    user_id = models.UUIDField(null=True, blank=True)
    contact = models.ForeignKey(Contact, null=True, blank=True, on_delete=models.SET_NULL)
    display_name = models.TextField()
    is_payer = models.BooleanField(default=False)
    paid_paise = models.BigIntegerField(default=0)
    owed_paise = models.BigIntegerField()
    settled_paise = models.BigIntegerField(default=0)
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "split_participants"
        managed = MANAGED


class Transaction(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    user_id = models.UUIDField()
    wallet = models.ForeignKey(Wallet, null=True, blank=True, on_delete=models.SET_NULL)
    amount_paise = models.BigIntegerField()
    type = models.CharField(max_length=16)
    category = models.CharField(max_length=64, default="Other")
    description = models.TextField(default="", blank=True)
    occurred_at = models.DateTimeField(default=dj_timezone.now)
    split = models.ForeignKey(Split, null=True, blank=True, on_delete=models.SET_NULL)
    idempotency_key = models.UUIDField(null=True, blank=True)
    is_reversed = models.BooleanField(default=False)
    reversed_by_id = models.UUIDField(null=True, blank=True)
    source_message = models.ForeignKey(ChatMessage, null=True, blank=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "transactions"
        managed = MANAGED


class IOU(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    user_id = models.UUIDField()
    contact = models.ForeignKey(Contact, null=True, blank=True, on_delete=models.SET_NULL)
    counterparty_user_id = models.UUIDField(null=True, blank=True)
    counterparty_name = models.TextField()
    direction = models.CharField(max_length=16)
    amount_paise = models.BigIntegerField()
    settled_paise = models.BigIntegerField(default=0)
    note = models.TextField(default="", blank=True)
    status = models.CharField(max_length=16, default="open")
    idempotency_key = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "ious"
        managed = MANAGED


class Settlement(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    user_id = models.UUIDField()
    contact = models.ForeignKey(Contact, null=True, blank=True, on_delete=models.SET_NULL)
    counterparty_name = models.TextField()
    direction = models.CharField(max_length=16)
    amount_paise = models.BigIntegerField()
    split = models.ForeignKey(Split, null=True, blank=True, on_delete=models.SET_NULL)
    iou = models.ForeignKey(IOU, null=True, blank=True, on_delete=models.SET_NULL)
    idempotency_key = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "settlements"
        managed = MANAGED


class AuditLog(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4)
    user_id = models.UUIDField()
    action = models.CharField(max_length=64)
    entity_type = models.CharField(max_length=64)
    entity_id = models.UUIDField(null=True, blank=True)
    metadata = models.JSONField(default=dict)
    created_at = models.DateTimeField(default=dj_timezone.now)

    class Meta:
        db_table = "audit_logs"
        managed = MANAGED
