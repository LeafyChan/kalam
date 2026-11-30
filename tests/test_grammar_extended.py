from speech_service.grammar import interpret


def readings(text):
    r = interpret(text)
    return [c["latex"] for c in r["candidates"]]


def test_functions_and_scope():
    assert readings("natural log of x") == [r"\ln\left(x\right)"]
    assert readings("sin of x") == [r"\sin\left(x\right)"]
    assert set(readings("sine x plus one")) == {r"\sin\left(x\right) + 1", r"\sin\left(x + 1\right)"}


def test_subscript_sum_derivative_abs():
    assert readings("x subscript one plus x subscript two") == [r"{x}_{1} + {x}_{2}"]
    assert readings("sum from i equals one to n of i") == [r"\sum_{i=1}^{n} i"]
    assert len(set(readings("sum from i equals one to n of i plus one"))) == 2
    assert readings("S equals sum from i equals one to n of i end sum plus one") == [r"S = \sum_{i=1}^{n} i + 1"]
    assert readings("derivative of x squared with respect to x") == [r"\frac{d}{dx}\left({x}^{2}\right)"]
    assert len(readings("magnitude of z minus w")) == 2


def test_integral_dx_and_relations():
    for p in ("integral from zero to one of x dx", "integral from zero to one of x d x",
              "Integral from zero to one of x DX"):
        assert readings(p) == [r"\int_{0}^{1} x\,dx"]
    assert readings("x is greater than or equal to five") == [r"x \geq 5"]


def test_ambiguity_is_kept_not_resolved():
    assert len(readings("a over b plus c over d")) == 2
    assert len(readings("a over b plus c over d end fraction")) == 1
    assert len(readings("square root of x squared plus y squared")) == 2
    assert len(readings("x to the power n plus one")) == 2


def test_matrix_rows_and_symbol_product():
    assert readings("matrix two by two row one a b row two c d") == [r"\begin{bmatrix}a & b \\ c & d\end{bmatrix}"]
    assert readings("pi r squared") == [r"\pi\,{r}^{2}"]
