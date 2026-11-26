import { describe, expect, it } from "vitest";
import {
  isExcludedStaffingCompany,
  isStaffingAgencyName,
  isStaffingCnae,
  staffingFiltersSelected,
} from "./staffing-company.js";

describe("staffing-company", () => {
  it("recognizes agency names from the smoke and common patterns", () => {
    expect(isStaffingAgencyName("TOP PEOPLE")).toBe(true);
    expect(isStaffingAgencyName("RHF TALENTOS São Paulo- Av. Paulista /SP")).toBe(true);
    expect(isStaffingAgencyName("EMPREGGA")).toBe(true);
    expect(isStaffingAgencyName("Meet Recrutamento e Seleção")).toBe(true);
    expect(isStaffingAgencyName("Randstad SP")).toBe(true);
    expect(isStaffingAgencyName("Consultoria de RH Mova")).toBe(true);
    expect(isStaffingAgencyName("132 DIAMANTINA INCORPORADORA SPE LTDA")).toBe(false);
    expect(isStaffingAgencyName("PALLADIUM ESTETICA LTDA")).toBe(false);
  });

  it("recognizes Receita CNAE 7810/7820/7830", () => {
    expect(isStaffingCnae("7810-5/00")).toBe(true);
    expect(isStaffingCnae("7820500")).toBe(true);
    expect(isStaffingCnae("8630503")).toBe(false);
  });

  it("keeps agencies when the user's filters target staffing", () => {
    expect(staffingFiltersSelected({ jobRoles: ["analista de RH"] })).toBe(true);
    expect(staffingFiltersSelected({ cnaes: ["7810500"] })).toBe(true);
    expect(staffingFiltersSelected({ jobRoles: ["vendas"], query: "vendas" })).toBe(false);
    expect(
      isExcludedStaffingCompany({ name: "TOP PEOPLE" }, { jobRoles: ["vendas"] }),
    ).toBe(true);
    expect(
      isExcludedStaffingCompany({ name: "TOP PEOPLE" }, { jobRoles: ["analista de RH"] }),
    ).toBe(false);
  });
});
