from decimal import Decimal, InvalidOperation, ROUND_HALF_UP


def to_paise(value: Decimal | int | float | str) -> int:
    """Convert major currency units (e.g. rupees) into exact integer minor units (paise)."""
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:
        raise ValueError("Invalid monetary amount.") from exc

    if not dec.is_finite():
        raise ValueError("Monetary amount must be finite.")

    scaled = (dec * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return int(scaled)


def allocate_equal_split(total_paise: int, count: int, remainder_recipient_index: int = 0) -> list[int]:
    """Split integer minor units across `count` shares with zero rounding loss."""
    if total_paise <= 0:
        raise ValueError("Total amount must be positive.")
    if count <= 0:
        raise ValueError("Participant count must be positive.")
    if not (0 <= remainder_recipient_index < count):
        raise ValueError("Invalid remainder recipient index.")

    base, remainder = divmod(total_paise, count)
    shares = [base] * count
    # Distribute remainder 1 paisa at a time starting from the chosen recipient
    for offset in range(remainder):
        idx = (remainder_recipient_index + offset) % count
        shares[idx] += 1
    return shares


def allocate_percent_split(total_paise: int, percents: list[Decimal | int | float | str]) -> list[int]:
    """Allocate `total_paise` across percentage weights summing to 100%."""
    if total_paise <= 0:
        raise ValueError("Total amount must be positive.")
    if not percents:
        raise ValueError("Percents cannot be empty.")

    dec_percents = [Decimal(str(p)) for p in percents]
    if any(p < 0 for p in dec_percents):
        raise ValueError("Split percentages cannot be negative.")

    total_pct = sum(dec_percents)
    if (total_pct - Decimal("100")).copy_abs() > Decimal("0.01"):
        raise ValueError("Split percentages must sum to 100%.")

    raw_shares = [(Decimal(total_paise) * pct) / Decimal("100") for pct in dec_percents]
    floored = [int(s) for s in raw_shares]
    remainder = total_paise - sum(floored)

    # Largest-remainder method guarantees exact sum == total_paise
    order = sorted(
        range(len(raw_shares)),
        key=lambda i: raw_shares[i] - Decimal(floored[i]),
        reverse=True,
    )
    for i in order[:remainder]:
        floored[i] += 1
    return floored


def allocate_exact_split(total_paise: int, exact_paise: list[int]) -> list[int]:
    """Validate and return exact share amounts that sum to `total_paise`."""
    if total_paise <= 0:
        raise ValueError("Total amount must be positive.")
    if not exact_paise:
        raise ValueError("Exact shares cannot be empty.")
    if any(share < 0 for share in exact_paise):
        raise ValueError("Exact split shares cannot be negative.")
    if sum(exact_paise) != total_paise:
        raise ValueError("Exact split shares do not add up to the total amount.")
    return list(exact_paise)
