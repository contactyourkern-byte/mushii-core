const TOKEN_PATTERN = /(?:\d+(?:\.\d*)?|\.\d+)|(?:\*\*|[()+\-*/%^])/y;

export function evaluateMathExpression(expression) {
  if (typeof expression !== "string" || expression.trim() === "") {
    throw new TypeError("A math expression is required");
  }
  if (expression.length > 128) {
    throw new RangeError("Math expression is too long");
  }

  const source = expression.replace(/\s+/g, "");
  const tokens = [];
  let offset = 0;

  while (offset < source.length) {
    TOKEN_PATTERN.lastIndex = offset;
    const match = TOKEN_PATTERN.exec(source);
    if (!match || match.index !== offset) {
      throw new SyntaxError("Math expression contains an unsupported character");
    }
    tokens.push(match[0]);
    if (tokens.length > 64) {
      throw new RangeError("Math expression has too many parts");
    }
    offset = TOKEN_PATTERN.lastIndex;
  }

  let index = 0;
  const peek = () => tokens[index];
  const consume = () => tokens[index++];

  function parsePrimary() {
    const token = consume();
    if (token === undefined) throw new SyntaxError("Expected a number");

    if (token === "(") {
      const value = parseExpression();
      if (consume() !== ")") throw new SyntaxError("Missing closing parenthesis");
      return value;
    }

    if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(token)) {
      const value = Number(token);
      if (!Number.isFinite(value)) throw new RangeError("Number is out of range");
      return value;
    }

    throw new SyntaxError("Expected a number");
  }

  function parsePower() {
    const left = parsePrimary();
    if (peek() === "**" || peek() === "^") {
      consume();
      const right = parseUnary();
      return finiteResult(left ** right);
    }
    return left;
  }

  function parseUnary() {
    if (peek() === "+") {
      consume();
      return parseUnary();
    }
    if (peek() === "-") {
      consume();
      return finiteResult(-parseUnary());
    }
    return parsePower();
  }

  function parseTerm() {
    let value = parseUnary();
    while (["*", "/", "%"].includes(peek())) {
      const operator = consume();
      const right = parseUnary();
      if ((operator === "/" || operator === "%") && right === 0) {
        throw new RangeError("Division by zero is not allowed");
      }
      if (operator === "*") value *= right;
      else if (operator === "/") value /= right;
      else value %= right;
      value = finiteResult(value);
    }
    return value;
  }

  function parseExpression() {
    let value = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const operator = consume();
      const right = parseTerm();
      value = finiteResult(operator === "+" ? value + right : value - right);
    }
    return value;
  }

  function finiteResult(value) {
    if (!Number.isFinite(value)) throw new RangeError("Math result is not finite");
    return value;
  }

  const result = parseExpression();
  if (index !== tokens.length) {
    throw new SyntaxError("Unexpected part of math expression");
  }
  return finiteResult(result);
}
