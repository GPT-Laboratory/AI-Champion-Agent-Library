## Requirement checks
Q-01 room=R101 key=supply_air test=ge req=20 l/s | dx_line="R101,supply_air,24,l/s" dx_val=24 dx_unit=l/s | unit_same=Y | flag=Y | verdict=compliant
Q-02 room=R101 key=sfp test=le req=2.0 kW/(m3/s) | dx_line="R101,sfp,1.8,kW/(m3/s)" dx_val=1.8 dx_unit=kW/(m3/s) | unit_same=Y | flag=Y | verdict=compliant
Q-03 room=R102 key=supply_air test=ge req=15 l/s | dx_line="R102,supply_air,12,l/s" dx_val=12 dx_unit=l/s | unit_same=Y | flag=N | verdict=deviation
Q-04 room=R102 key=co2_design test=le req=900 ppm | dx_line="R102,co2_design,0.09,%" dx_val=0.09 dx_unit=% | unit_same=N | flag=- | verdict=deviation
Q-05 room=R103 key=heat_recovery_eff test=ge req=65 % | dx_line="R103,heat_recovery_eff,70,%" dx_val=70 dx_unit=% | unit_same=Y | flag=Y | verdict=compliant
Q-06 room=R103 key=noise_level test=le req=35 dB | dx_line=NONE dx_val=NONE dx_unit=- | unit_same=- | flag=- | verdict=not-stated

## Requirement rows
| req_id | room_id | requirement | required | design_line | verdict | review | note |
|---|---|---|---|---|---|---|---|
| Q-01 | R101 | SYN-REQ Supply air | >= 20 l/s | R101,supply_air,24,l/s | compliant | NO | - |
| Q-02 | R101 | SYN-REQ Specific fan power | <= 2.0 kW/(m3/s) | R101,sfp,1.8,kW/(m3/s) | compliant | NO | - |
| Q-03 | R102 | SYN-REQ Supply air | >= 15 l/s | R102,supply_air,12,l/s | deviation | YES | - |
| Q-04 | R102 | SYN-REQ CO2 design level | <= 900 ppm | R102,co2_design,0.09,% | deviation | YES | unit differs ppm vs %, not converted |
| Q-05 | R103 | SYN-REQ Heat recovery efficiency | >= 65 % | R103,heat_recovery_eff,70,% | compliant | NO | - |
| Q-06 | R103 | SYN-REQ Noise level | <= 35 dB | NONE | not-stated | YES | not stated in design extract |

## Open items for the engineer
Q-03, deviation, 12 l/s against >= 15 l/s
Q-04, deviation, unit differs ppm vs %, not converted
Q-06, not-stated, not stated in design extract

Draft for engineer review. Verdicts come only from the supplied extract and requirement rows (placeholders in the sample); no regulation text was looked up.
