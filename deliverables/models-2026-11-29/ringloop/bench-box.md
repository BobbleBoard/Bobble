| model                          |       size |     params | backend    | ngl |  fa |            test |                  t/s |
| ------------------------------ | ---------: | ---------: | ---------- | --: | --: | --------------: | -------------------: |
| bailingmoe2_loop 16B.A1B Q4_K - Medium |   9.14 GiB |    16.27 B | CUDA       |  99 |   1 |           pp512 |     9563.11 ± 197.06 |
| bailingmoe2_loop 16B.A1B Q4_K - Medium |   9.14 GiB |    16.27 B | CUDA       |  99 |   1 |          pp4096 |      8789.16 ± 25.64 |
| bailingmoe2_loop 16B.A1B Q4_K - Medium |   9.14 GiB |    16.27 B | CUDA       |  99 |   1 |           tg128 |        350.65 ± 0.30 |

build: a9cbbc950 (12845)
build: a9cbbc950 (12845)
| bailingmoe2_loop 16B.A1B Q4_K - Medium |   9.14 GiB |    16.27 B | CUDA       |  99 |   1 |  pp512 @ d16384 |     6047.24 ± 114.10 |
| bailingmoe2_loop 16B.A1B Q4_K - Medium |   9.14 GiB |    16.27 B | CUDA       |  99 |   1 |  tg128 @ d16384 |        249.90 ± 1.09 |
