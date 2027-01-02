# Endurance

One worker per stage serves a repeating three-request pattern with fresh contexts at eight-second intervals. The paced interval includes idle time. Active time sums native request timers. No inference about continuous saturation follows.

450 responses in 3600.5 s, 935.8 s active. Peak working set 4357.0 MiB. Private memory changed from 132.5 to 133.6 MiB. Whole-drive read/write 0.878/3.342 GB.

113 responses in 900.6 s, 229.1 s active. Peak working set 4355.3 MiB. Private memory changed from 132.5 to 133.1 MiB. Whole-drive read/write 1.102/0.720 GB.

paced-endurance-3600 first versus last 10 median worker seconds 2.93 vs 1.98, median private MiB 132.93 vs 133.87. Available physical memory bottomed at 13709 MiB.

paced-endurance-900 first versus last 10 median worker seconds 3.03 vs 1.86, median private MiB 132.81 vs 133.06. Available physical memory bottomed at 13654 MiB.

All 113 and 450 token sequences matched their short-run controls. No worker reset occurred within a stage. The first worker rose from about 0.6 to 4.57 GB resident while private memory changed by under 1 MB. A separate below-normal, single-job build occurred during minutes 14 to 17 of the hour and contributed to drive activity. No concurrent inference campaign was running. No longer stage was justified by this repeated two-prompt load.
