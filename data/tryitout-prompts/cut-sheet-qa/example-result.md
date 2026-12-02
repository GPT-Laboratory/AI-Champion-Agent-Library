## Requirement checks
S-01 key=body_material test=eq req=brass - | cs_line="body_material: brass" cs_val=brass cs_unit=- | unit_same=Y | flag=Y | verdict=compliant
S-02 key=max_working_pressure test=ge req=10 bar | cs_line="max_working_pressure: 16 bar" cs_val=16 cs_unit=bar | unit_same=Y | flag=Y | verdict=compliant
S-03 key=max_temperature test=ge req=120 C | cs_line="max_temperature: 110 C" cs_val=110 cs_unit=C | unit_same=Y | flag=N | verdict=deviation
S-04 key=connection test=eq req=press - | cs_line="connection: compression" cs_val=compression cs_unit=- | unit_same=Y | flag=N | verdict=deviation
S-05 key=test_pressure test=ge req=1.6 MPa | cs_line="test_pressure: 25 bar" cs_val=25 cs_unit=bar | unit_same=N | flag=- | verdict=deviation
S-06 key=fire_class test=eq req=SYN-FR-1 - | cs_line=NONE cs_val=NONE cs_unit=- | unit_same=- | flag=- | verdict=not-stated

## Requirement rows
| req_id | requirement | required | cut_sheet_line | verdict | review | note |
|---|---|---|---|---|---|---|
| S-01 | Body material | = brass | body_material: brass | compliant | NO | - |
| S-02 | Working pressure | >= 10 bar | max_working_pressure: 16 bar | compliant | NO | - |
| S-03 | Temperature rating | >= 120 C | max_temperature: 110 C | deviation | YES | - |
| S-04 | Connection type | = press | connection: compression | deviation | YES | - |
| S-05 | Test pressure | >= 1.6 MPa | test_pressure: 25 bar | deviation | YES | unit differs MPa vs bar, not converted |
| S-06 | Fire class | = SYN-FR-1 | NONE | not-stated | YES | not stated on cut sheet |

## Open items for the engineer
S-03, deviation, 110 C against >= 120 C
S-04, deviation, compression against = press
S-05, deviation, unit differs MPa vs bar, not converted
S-06, not-stated, not stated on cut sheet

Draft for engineer review. Verdicts come only from the supplied synthetic cut sheet and specification excerpt; no manufacturer data was looked up.
