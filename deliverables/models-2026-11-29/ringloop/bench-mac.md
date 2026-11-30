| model                          |       size |     params | backend    | threads |  fa |            test |                  t/s |
| ------------------------------ | ---------: | ---------: | ---------- | ------: | --: | --------------: | -------------------: |
| bailingmoe2_loop 16B.A1B Q4_K - Medium |   9.14 GiB |    16.27 B | MTL,BLAS   |       5 |   1 |           pp512 |      2715.91 ± 14.16 |
| bailingmoe2_loop 16B.A1B Q4_K - Medium |   9.14 GiB |    16.27 B | MTL,BLAS   |       5 |   1 |          pp4096 |     2261.95 ± 111.35 |
| bailingmoe2_loop 16B.A1B Q4_K - Medium |   9.14 GiB |    16.27 B | MTL,BLAS   |       5 |   1 |           tg128 |        128.05 ± 0.98 |

build: a9cbbc950 (12845)
