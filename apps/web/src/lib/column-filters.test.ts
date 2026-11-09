import { describe, expect, it } from "vitest";
import {
  BLANK,
  type ColumnValues,
  distinctValues,
  filterByColumns,
  withColumnFilter,
} from "./column-filters";

type Row = { name: string; role: string; channels: string[] };

const rows: Row[] = [
  { name: "Ana", role: "Compras", channels: ["Email", "Phone"] },
  { name: "Bruno", role: "", channels: [] },
  { name: "Carla", role: "Compras", channels: ["Phone"] },
  { name: "Davi", role: "Marketing", channels: ["Email"] },
];
const accessors: Record<string, ColumnValues<Row>> = {
  name: (row) => row.name,
  role: (row) => row.role,
  channels: (row) => row.channels,
};

describe("distinctValues", () => {
  it("lists each value once, in alphabetical order, with the blank last", () => {
    expect(distinctValues(rows, accessors.role as ColumnValues<Row>)).toEqual([
      "Compras",
      "Marketing",
      BLANK,
    ]);
  });

  it("counts every value of a column that holds several, and a row with none as blank", () => {
    expect(distinctValues(rows, accessors.channels as ColumnValues<Row>)).toEqual([
      "Email",
      "Phone",
      BLANK,
    ]);
  });
});

describe("filterByColumns", () => {
  it("keeps every row while nothing is filtered", () => {
    expect(filterByColumns(rows, {}, accessors)).toHaveLength(4);
  });

  it("keeps the rows whose value is ticked", () => {
    const kept = filterByColumns(rows, { role: new Set(["Compras"]) }, accessors);
    expect(kept.map((row) => row.name)).toEqual(["Ana", "Carla"]);
  });

  it("can pick the rows with nothing in the column", () => {
    const kept = filterByColumns(rows, { role: new Set([BLANK]) }, accessors);
    expect(kept.map((row) => row.name)).toEqual(["Bruno"]);
  });

  it("keeps a row when any of its values is ticked, and needs every filtered column to agree", () => {
    expect(
      filterByColumns(rows, { channels: new Set(["Email"]) }, accessors).map((row) => row.name),
    ).toEqual(["Ana", "Davi"]);
    expect(
      filterByColumns(
        rows,
        { channels: new Set(["Email"]), role: new Set(["Compras"]) },
        accessors,
      ).map((row) => row.name),
    ).toEqual(["Ana"]);
  });

  it("shows nothing when every value is unticked", () => {
    expect(filterByColumns(rows, { role: new Set() }, accessors)).toEqual([]);
  });
});

describe("withColumnFilter", () => {
  it("sets and takes away the filter of one column without touching the others", () => {
    const filtered = withColumnFilter({ role: new Set(["Compras"]) }, "name", new Set(["Ana"]));
    expect(Object.keys(filtered).sort()).toEqual(["name", "role"]);
    expect(Object.keys(withColumnFilter(filtered, "role", null))).toEqual(["name"]);
  });
});
