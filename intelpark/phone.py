import re

import phonenumbers


def normalize_phone(value):
    """Normalize a +7 phone number to the digits Intelpark expects."""
    if isinstance(value, str) and re.fullmatch(r"\+?[\d\s().-]{1,48}", value.strip()):
        try:
            number = phonenumbers.parse(value, "RU")
        except phonenumbers.NumberParseException:
            pass
        else:
            if number.country_code == 7 and phonenumbers.is_valid_number(number):
                return phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164)[1:]
    raise ValueError("Enter a valid +7 phone number, for example +7 (999) 123-45-67")


def format_gate_phone(value):
    """Return display and dialing forms of a gate phone number."""
    if not re.fullmatch(r"\+?[\d\s().-]{1,48}", value):
        return None
    try:
        number = phonenumbers.parse(value, "RU")
    except phonenumbers.NumberParseException:
        return None
    if not phonenumbers.is_possible_number(number):
        return None
    return (
        phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.INTERNATIONAL),
        phonenumbers.format_number(number, phonenumbers.PhoneNumberFormat.E164),
    )
