const test = require("node:test");
const assert = require("node:assert/strict");
const { validateMatrixData } = require("../server");

function validMatrix() {
    return Array.from({ length: 36 }, (_, sheetIndex) =>
        Array.from({ length: 25 }, (_, pointIndex) => ({
            dayNumber: sheetIndex + 1,
            pointId: pointIndex,
            text: ""
        }))
    );
}

test("accepts a complete 36 by 25 matrix", () => {
    assert.equal(validateMatrixData(validMatrix()), true);
});

test("rejects incomplete matrices and malformed points", () => {
    const matrix = validMatrix();
    matrix[4].pop();
    assert.equal(validateMatrixData(matrix), false);

    const badPoint = validMatrix();
    badPoint[0][0].pointId = 1;
    assert.equal(validateMatrixData(badPoint), false);
});

test("rejects oversized or non-text point values", () => {
    const oversized = validMatrix();
    oversized[0][0].text = "x".repeat(501);
    assert.equal(validateMatrixData(oversized), false);

    const nonText = validMatrix();
    nonText[0][0].text = { value: "not text" };
    assert.equal(validateMatrixData(nonText), false);
});
