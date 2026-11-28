"""torch's CPU `rand(float64)` stream and `special.ndtri`, in numpy."""
import numpy as np

_P0 = [-5.99633501014107895267e1, 9.80010754185999661536e1, -5.66762857469070293439e1,
       1.39312609387279679503e1, -1.23916583867381258016e0]
_Q0 = [1.0, 1.95448858338141759834e0, 4.67627912898881538453e0, 8.63602421390890590575e1,
       -2.25462687854119370527e2, 2.00260212380060660359e2, -8.20372256168333339912e1,
       1.59056225126211695515e1, -1.18331621121330003142e0]
_P1 = [4.05544892305962419923e0, 3.15251094599893866154e1, 5.71628192246421288162e1,
       4.40805073893200834700e1, 1.46849561928858024014e1, 2.18663306850790267539e0,
       -1.40256079171354495875e-1, -3.50424626827848203418e-2, -8.57456785154685413611e-4]
_Q1 = [1.0, 1.57799883256466749731e1, 4.53907635128879210584e1, 4.13172038254672030440e1,
       1.50425385692907503408e1, 2.50464946208309415979e0, -1.42182922854787788574e-1,
       -3.80806407691578277194e-2, -9.33259480895457427372e-4]
_P2 = [3.23774891776946035970e0, 6.91522889068984211695e0, 3.93881025292474443415e0,
       1.33303460815807542389e0, 2.01485389549179081538e-1, 1.23716634817820021358e-2,
       3.01581553508235416007e-4, 2.65806974686737550832e-6, 6.23974539184983293730e-9]
_Q2 = [1.0, 6.02427039364742014255e0, 3.67983563856160859403e0, 1.37702099489081330271e0,
       2.16236993594496635890e-1, 1.34204006088543189037e-2, 3.28014464682127739104e-4,
       2.89247864745380683936e-6, 6.79019408009981274425e-9]
_EXP_M2 = 0.13533528323661269189
_S2PI = 2.50662827463100050242e0


def _polevl(x, coef):
    acc = np.full_like(x, coef[0])
    for c in coef[1:]:
        acc = acc * x + c
    return acc


def ndtri(y0):
    """Cephes ndtri, vectorised, in the order torch's calc_ndtri evaluates it."""
    y0 = np.asarray(y0, dtype=np.float64)
    code = ~(y0 > 1.0 - _EXP_M2)
    y = np.where(code, y0, 1.0 - y0)
    out = np.empty_like(y)
    central = y > _EXP_M2
    yc = y[central] - 0.5
    y2 = yc * yc
    out[central] = (yc + yc * (y2 * _polevl(y2, _P0) / _polevl(y2, _Q0))) * _S2PI
    tail = ~central
    yt = y[tail]
    x = np.sqrt(-2.0 * np.log(yt))
    x0 = x - np.log(x) / x
    z = 1.0 / x
    near = x < 8.0
    x1 = np.where(near, z * _polevl(z, _P1) / _polevl(z, _Q1), z * _polevl(z, _P2) / _polevl(z, _Q2))
    xt = x0 - x1
    out[tail] = np.where(code[tail], -xt, xt)
    # torch's special values; never reached through the clamp the caller applies
    out = np.where(y0 == 0.0, -np.inf, np.where(y0 == 1.0, np.inf, out))
    return out


def torch_cpu_rand_float64(seed, count):
    """`torch.rand(count, generator=torch.Generator('cpu').manual_seed(seed), dtype=float64)`:
    mt19937 seeded with the low 32 bits; each double from two 32-bit draws (hi, lo)
    as ((hi << 32 | lo) & (2^53 - 1)) * 2^-53."""
    bg = np.random.MT19937(0)
    bg._legacy_seeding(int(seed) & 0xFFFFFFFF)
    raw = bg.random_raw(2 * count).astype(np.uint64)
    hi, lo = raw[0::2], raw[1::2]
    bits = ((hi << np.uint64(32)) | lo) & np.uint64((1 << 53) - 1)
    return bits.astype(np.float64) * (1.0 / (1 << 53))
