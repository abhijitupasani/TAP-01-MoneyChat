def simplify_debts(net_balances_paise: dict[str, int]) -> list[dict]:
    """
    Compute minimum-transfer settlement plan from net balances (paise).
    Positive balance = should receive money; negative = owes money.
    """
    creditors: list[list] = []
    debtors: list[list] = []

    for person, amount in net_balances_paise.items():
        if amount > 0:
            creditors.append([person, amount])
        elif amount < 0:
            debtors.append([person, -amount])

    creditors.sort(key=lambda x: x[1], reverse=True)
    debtors.sort(key=lambda x: x[1], reverse=True)

    transfers: list[dict] = []
    i = 0
    j = 0

    while i < len(debtors) and j < len(creditors):
        debtor_name, debt_amt = debtors[i]
        creditor_name, cred_amt = creditors[j]
        transfer = min(debt_amt, cred_amt)
        if transfer > 0:
            transfers.append(
                {
                    "from": debtor_name,
                    "to": creditor_name,
                    "amount_paise": transfer,
                }
            )
        debtors[i][1] -= transfer
        creditors[j][1] -= transfer
        if debtors[i][1] == 0:
            i += 1
        if creditors[j][1] == 0:
            j += 1

    return transfers
