from speech_service.grammar import interpret


def trees(text):
    return [c["tree"] for c in interpret(text)["candidates"]]


def test_integration_by_parts():
    body = ["Multiply", "x", ["Power", "e", "x"]]
    assert trees("Capital I equals the integral from zero to one of x times e to the x, with respect to x.") == [
        ["Equals", "I", ["Integral", body, "x", 0, 1]]]
    assert trees("Capital I equals x times e to the x, evaluated from zero to one, "
                 "minus the integral from zero to one of e to the x, with respect to x.") == [
        ["Equals", "I", ["Subtract", ["Evaluate", body, 0, 1], ["Integral", ["Power", "e", "x"], "x", 0, 1]]]]
    assert trees("Capital I equals e minus open parenthesis e minus one close parenthesis, equals one.") == [
        ["Equals", ["Equals", "I", ["Subtract", "e", ["Group", ["Subtract", "e", 1]]]], 1]]


def test_partial_matrix_and_authored_order():
    assert trees("matrix two by two with entries A B B A") == [["Matrix", ["Row", "A", "B"], ["Row", "B", "A"]]]
    assert trees("matrix one by two") == [["Matrix", ["Row", ["Blank"], ["Blank"]]]]
    assert not trees("matrix two by two with entries one two three")
    assert trees("A times B") != trees("B times A")
    assert trees("AB") == [["Multiply", "A", "B"]]
    assert trees("minus x") == [["Negate", "x"]]


def test_grouping_and_ambiguous_fraction():
    assert len(trees("x plus one over two")) == 2
    assert len(trees("x over two plus one")) == 2
    assert trees("open bracket x plus one close bracket over two") == [
        ["Divide", ["Group", ["Add", "x", 1]], 2]]
    assert not trees("open bracket x plus one")
    assert trees("bracket x minus three times bracket x minus two equals zero") == [
        ["Equals", ["Multiply", ["Group", ["Subtract", "x", 3]], ["Group", ["Subtract", "x", 2]]], 0]]
def test_dictated_row_entries():
    assert trees("row entries zero, negative two") == [["Row", 0, ["Negate", 2]]]
    assert trees("row entries 11 comma -2.50") == [["Row", 11, ["Negate", ["Literal", "2.50"]]]]
    assert trees("row entries negative three positive four") == [["Row", ["Negate", 3], 4]]
    assert trees("row entries twenty three, 99999999999999999999") == [["Row", 23, ["Literal", "99999999999999999999"]]]
    assert not trees("row entries one,,three")


def test_power_of_log_and_homophones():
    assert trees("x to the power long n") == [["Power", "x", ["Log", "n"]]]
    assert trees("x to the power long in") == [["Power", "x", ["Log", "n"]]]
    assert trees("x raised to the power long n") == [["Power", "x", ["Log", "n"]]]
    assert trees("x to the power minus long n") == [["Power", "x", ["Negate", ["Log", "n"]]]]
    assert trees("e to the power minus x") == [["Power", "e", ["Negate", "x"]]]
    assert interpret("x to the power long n")["candidates"][0]["latex"] == "{x}^{\\log\\left(n\\right)}"

