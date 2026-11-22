import { describe, expect, it } from "vitest";
import {
  CreateBookingCalendarInput,
  computeAvailableSlots,
  generateBookingSlug,
  hasHostConflict,
  isLegalCalendarSlot,
  pickRoundRobinHost,
  resolveCompanyFromBookingInput,
  shouldAdvanceStageOnBooking,
  zonedLocalToUtc,
} from "./bookings.js";

describe("bookings contracts", () => {
  describe("timezone slot calculation", () => {
    it("respects calendar timezone (America/Sao_Paulo UTC-3) regardless of server timezone", () => {
      // Monday 2026-11-23 09:00 in America/Sao_Paulo is 12:00Z
      const utc = zonedLocalToUtc("2026-11-23", "09:00", "America/Sao_Paulo");
      expect(utc?.toISOString()).toBe("2026-11-23T12:00:00.000Z");

      // Tuesday 2026-11-24 09:00 in Asia/Tokyo (UTC+9) is 00:00Z
      const tokyo = zonedLocalToUtc("2026-11-24", "09:00", "Asia/Tokyo");
      expect(tokyo?.toISOString()).toBe("2026-11-24T00:00:00.000Z");

      // DST handling in America/New_York (EDT UTC-4 in July, EST UTC-5 in December)
      const nySummer = zonedLocalToUtc("2026-07-15", "09:00", "America/New_York");
      const nyWinter = zonedLocalToUtc("2026-12-15", "09:00", "America/New_York");
      expect(nySummer?.toISOString()).toBe("2026-07-15T13:00:00.000Z");
      expect(nyWinter?.toISOString()).toBe("2026-12-15T14:00:00.000Z");

      // Spring-forward gap in America/New_York (2026-03-08 02:30 does not exist)
      expect(zonedLocalToUtc("2026-03-08", "02:30", "America/New_York")).toBeNull();
    });

    it("computes free slots honoring minNotice, window, weekdays, holidays, and host buffer", () => {
      // Now: Monday 2026-11-23 09:00 São Paulo (12:00Z), minNotice 120m -> earliest 11:00 SP (14:00Z)
      const now = new Date("2026-11-23T12:00:00.000Z");
      const slots = computeAvailableSlots({
        calendar: {
          timezone: "America/Sao_Paulo",
          durationMinutes: 30,
          bufferMinutes: 10,
          minNoticeMinutes: 120,
          maxAdvanceDays: 7,
          availableDays: [1, 2, 3, 4, 5],
          windowStart: "09:00",
          windowEnd: "12:00",
          skipBrazilHolidays: true,
          hostUserIds: ["host-1"],
        },
        existingBookings: [
          {
            id: "b-1",
            hostUserId: "host-1",
            // 11:00–11:30 SP (14:00Z–14:30Z)
            startsAt: new Date("2026-11-23T14:00:00.000Z"),
            endsAt: new Date("2026-11-23T14:30:00.000Z"),
          },
        ],
        fromDate: "2026-11-23",
        days: 1,
        now,
      });

      // 09:00, 09:30, 10:00, 10:30 excluded by minNotice (< 11:00 SP)
      // 11:00 excluded by existing booking b-1
      // 11:30 excluded by 10m buffer after b-1 (14:30 + 10m > 14:30)
      expect(slots).toEqual([]);

      // With bufferMinutes = 0, 11:30 SP (14:30Z) is free
      const noBufferSlots = computeAvailableSlots({
        calendar: {
          timezone: "America/Sao_Paulo",
          durationMinutes: 30,
          bufferMinutes: 0,
          minNoticeMinutes: 120,
          maxAdvanceDays: 7,
          availableDays: [1, 2, 3, 4, 5],
          windowStart: "09:00",
          windowEnd: "12:00",
          skipBrazilHolidays: true,
          hostUserIds: ["host-1"],
        },
        existingBookings: [
          {
            id: "b-1",
            hostUserId: "host-1",
            startsAt: new Date("2026-11-23T14:00:00.000Z"),
            endsAt: new Date("2026-11-23T14:30:00.000Z"),
          },
        ],
        fromDate: "2026-11-23",
        days: 1,
        now,
      });
      expect(noBufferSlots).toHaveLength(1);
      expect(noBufferSlots[0]?.localTime).toBe("11:30");
      expect(noBufferSlots[0]?.startsAt).toBe("2026-11-23T14:30:00.000Z");
    });

    it("skips Brazilian national holidays when skipBrazilHolidays is enabled", () => {
      // 2026-12-25 is Natal (Friday)
      const now = new Date("2026-12-23T12:00:00.000Z");
      const slots = computeAvailableSlots({
        calendar: {
          timezone: "America/Sao_Paulo",
          durationMinutes: 60,
          bufferMinutes: 0,
          minNoticeMinutes: 0,
          maxAdvanceDays: 10,
          availableDays: [1, 2, 3, 4, 5],
          windowStart: "10:00",
          windowEnd: "11:00",
          skipBrazilHolidays: true,
          hostUserIds: ["host-1"],
        },
        existingBookings: [],
        fromDate: "2026-12-24",
        days: 3,
        now,
      });
      expect(slots.map((s) => s.localDate)).toEqual(["2026-12-24"]);
    });

    it("validates exact slot alignment via isLegalCalendarSlot", () => {
      const calendar = {
        timezone: "America/Sao_Paulo",
        durationMinutes: 30,
        bufferMinutes: 10,
        minNoticeMinutes: 60,
        maxAdvanceDays: 14,
        availableDays: [1, 2, 3, 4, 5],
        windowStart: "09:00",
        windowEnd: "17:00",
        skipBrazilHolidays: true,
        hostUserIds: ["host-1"],
      };
      const now = new Date("2026-11-23T10:00:00.000Z");
      expect(
        isLegalCalendarSlot({ calendar, startsAt: new Date("2026-11-23T12:00:00.000Z"), now }),
      ).toBe(true);
      expect(
        isLegalCalendarSlot({ calendar, startsAt: new Date("2026-11-23T12:15:00.000Z"), now }),
      ).toBe(false);
      expect(
        isLegalCalendarSlot({ calendar, startsAt: new Date("2026-11-23T12:00:05.000Z"), now }),
      ).toBe(false);
    });
  });

  describe("host conflict & round-robin distribution", () => {
    it("detects overlap and buffer conflicts for the same host only", () => {
      const existing = [
        {
          id: "b1",
          hostUserId: "host-a",
          startsAt: new Date("2026-11-24T13:00:00.000Z"),
          endsAt: new Date("2026-11-24T13:30:00.000Z"),
        },
      ];
      // Exact same slot for host-a -> conflict
      expect(
        hasHostConflict({
          existingBookings: existing,
          hostUserId: "host-a",
          startsAt: new Date("2026-11-24T13:00:00.000Z"),
          endsAt: new Date("2026-11-24T13:30:00.000Z"),
          bufferMinutes: 10,
        }),
      ).toBe(true);

      // Immediately after within 10m buffer -> conflict
      expect(
        hasHostConflict({
          existingBookings: existing,
          hostUserId: "host-a",
          startsAt: new Date("2026-11-24T13:35:00.000Z"),
          endsAt: new Date("2026-11-24T14:05:00.000Z"),
          bufferMinutes: 10,
        }),
      ).toBe(true);

      // Exact same slot for host-b -> no conflict
      expect(
        hasHostConflict({
          existingBookings: existing,
          hostUserId: "host-b",
          startsAt: new Date("2026-11-24T13:00:00.000Z"),
          endsAt: new Date("2026-11-24T13:30:00.000Z"),
          bufferMinutes: 10,
        }),
      ).toBe(false);

      // Rescheduling b1 itself -> excluded
      expect(
        hasHostConflict({
          existingBookings: existing,
          hostUserId: "host-a",
          startsAt: new Date("2026-11-24T13:00:00.000Z"),
          endsAt: new Date("2026-11-24T13:30:00.000Z"),
          bufferMinutes: 10,
          excludeBookingId: "b1",
        }),
      ).toBe(false);
    });

    it("rotates fairly and predictably across multiple hosts and skips busy hosts", () => {
      const hosts = ["alice", "bob", "carol"];
      let cursor = 0;

      const p1 = pickRoundRobinHost({
        hostUserIds: hosts,
        roundRobinCursor: cursor,
        busyHostIds: new Set(),
      });
      expect(p1).toEqual({ hostUserId: "alice", pickedIndex: 0, nextCursor: 1 });
      cursor = p1!.nextCursor;

      const p2 = pickRoundRobinHost({
        hostUserIds: hosts,
        roundRobinCursor: cursor,
        busyHostIds: new Set(),
      });
      expect(p2).toEqual({ hostUserId: "bob", pickedIndex: 1, nextCursor: 2 });
      cursor = p2!.nextCursor;

      const p3 = pickRoundRobinHost({
        hostUserIds: hosts,
        roundRobinCursor: cursor,
        busyHostIds: new Set(),
      });
      expect(p3).toEqual({ hostUserId: "carol", pickedIndex: 2, nextCursor: 0 });
      cursor = p3!.nextCursor;

      // Alice is busy -> Bob gets it and cursor moves to Carol (2) so Bob doesn't get two in a row
      const p4 = pickRoundRobinHost({
        hostUserIds: hosts,
        roundRobinCursor: cursor,
        busyHostIds: new Set(["alice"]),
      });
      expect(p4).toEqual({ hostUserId: "bob", pickedIndex: 1, nextCursor: 2 });
      cursor = p4!.nextCursor;

      // All busy -> null
      expect(
        pickRoundRobinHost({
          hostUserIds: hosts,
          roundRobinCursor: cursor,
          busyHostIds: new Set(["alice", "bob", "carol"]),
        }),
      ).toBeNull();
    });
  });

  describe("funnel stage advancement & B2B company rules", () => {
    it("advances only pre-meeting stages and never touches discarded or in_crm", () => {
      expect(shouldAdvanceStageOnBooking("discovery")).toBe(true);
      expect(shouldAdvanceStageOnBooking("hot")).toBe(true);
      expect(shouldAdvanceStageOnBooking("fit")).toBe(true);
      expect(shouldAdvanceStageOnBooking("reaching_out")).toBe(true);
      expect(shouldAdvanceStageOnBooking("replied")).toBe(true);
      expect(shouldAdvanceStageOnBooking("meeting")).toBe(false);
      expect(shouldAdvanceStageOnBooking("in_crm")).toBe(false);
      expect(shouldAdvanceStageOnBooking("discarded")).toBe(false);
    });

    it("requires a company name or corporate email domain", () => {
      expect(
        resolveCompanyFromBookingInput({
          guestCompany: "Acme Logística",
          guestEmail: "ana@gmail.com",
        }),
      ).toEqual({ ok: true, companyName: "Acme Logística", corporateDomain: null });

      expect(
        resolveCompanyFromBookingInput({
          guestCompany: "",
          guestEmail: "ana@acme-industrial.com.br",
        }),
      ).toEqual({
        ok: true,
        companyName: "Acme Industrial",
        corporateDomain: "acme-industrial.com.br",
      });

      const webmailOnly = resolveCompanyFromBookingInput({
        guestCompany: "",
        guestEmail: "joao@gmail.com",
      });
      expect(webmailOnly.ok).toBe(false);
    });

    it("generates URL-safe slugs of at least 16 chars and rejects unsafe meeting URLs", () => {
      const slug = generateBookingSlug("Demo Comercial 30 min", "a1b2c3d4e5f6");
      expect(slug.length).toBeGreaterThanOrEqual(16);
      expect(slug).toMatch(/^[A-Za-z0-9_-]{16,64}$/);

      expect(
        CreateBookingCalendarInput.safeParse({
          name: "Demo",
          meetingUrl: "javascript:alert(1)",
        }).success,
      ).toBe(false);

      expect(
        CreateBookingCalendarInput.safeParse({
          name: "Demo",
          meetingUrl: "https://meet.google.com/abc-defg-hij",
        }).success,
      ).toBe(true);
    });
  });
});
