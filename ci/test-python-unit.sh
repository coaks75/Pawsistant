#!/usr/bin/env bash
set -euo pipefail

find custom_components -name "*.py" -exec python -m py_compile {} +
# Run real-HA tests first (before any mock contamination)
python -m pytest tests/test_sensor_utils.py tests/test_import_export_ha.py \
  tests/test_admin_gates_ha.py tests/test_options_flow_ha.py \
  tests/test_services_contract_ha.py tests/test_diagnostics_ha.py \
  tests/test_blocking_calls_ha.py tests/test_event_fields_ha.py tests/test_sleep_ha.py tests/test_medicine_ha.py tests/test_totals_ha.py tests/test_pictures_ha.py tests/test_reminders_ha.py tests/test_charts_ha.py -v
# Run all remaining tests (use HA mocks)
python -m pytest tests/ -v --ignore=tests/integration --ignore=tests/test_sensor_utils.py \
  --ignore=tests/test_import_export_ha.py --ignore=tests/test_admin_gates_ha.py \
  --ignore=tests/test_options_flow_ha.py --ignore=tests/test_services_contract_ha.py \
  --ignore=tests/test_diagnostics_ha.py --ignore=tests/test_blocking_calls_ha.py \
  --ignore=tests/test_event_fields_ha.py --ignore=tests/test_sleep_ha.py --ignore=tests/test_medicine_ha.py --ignore=tests/test_totals_ha.py --ignore=tests/test_pictures_ha.py --ignore=tests/test_reminders_ha.py --ignore=tests/test_charts_ha.py
