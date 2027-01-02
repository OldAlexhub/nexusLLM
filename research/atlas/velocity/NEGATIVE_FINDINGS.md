# Failures and decisions

1. Routing and numerical fidelity are sensitive to CPU build options. The Arabic divergence returned when the matrix kernel was disabled. All paired enabled controls passed.
2. Bound OLMoE execution cost more time than stock on every matched pair. The single-lane speed observations on a larger model use a different control.
3. The second lane did not beat the single-lane observation on the sum. Decoding remains bandwidth-sensitive. No performance objective is validated by one warm observation.
4. The prompt-lookup copy case accepted proposals but slowed down. The list yielded no proposals on the fitting target.
5. The mixed projection selection exceeded its validation error threshold on at least one projection. It has no end-to-end quality evidence.
6. An online thread policy benefited from a slow first control in the raw totals. Removing that pair as a disclosed sensitivity check reverses the ordering.
7. A mutex timeout terminated the first continuous session after 669.55 seconds. Its successor stopped at a projected deadline after 674.61 seconds. Neither reached 15 minutes. OVERSIZED_ENDURANCE.md records the separate follow-up.
8. Larger-model acquisition, full stock BF16 validation and hour-long continuous inference were not admitted. These are missing results. The report retains those distinctions.
