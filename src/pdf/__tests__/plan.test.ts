/** The floor plan drawn on an estimate's cover: every room there, as large as it was measured, nothing on top of another. */
import { describe, expect, it } from "vitest";
import { floorsText, planLevels, planOf, roomLabel, squarify, type PlacedRoom, type PlanRoom } from "../plan";

const flat: PlanRoom[] = [
  { name: "ريسبشن", kind: "RECEPTION", area: 42.5 },
  { name: "نوم رئيسية", kind: "BEDROOM", area: 21 },
  { name: "نوم 2", kind: "BEDROOM", area: 16.4 },
  { name: "مطبخ", kind: "KITCHEN", area: 12.2 },
  { name: "طرقة", kind: "CORRIDOR", area: 9 },
  { name: "حمام", kind: "BATHROOM", area: 5.6 },
  { name: "تراس", kind: "BALCONY", area: 8 },
];
const box = { w: 130, h: 110 };
const inside = (a: PlacedRoom, b: PlacedRoom) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.01 &&
  Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.01;

describe("planOf", () => {
  const plan = planOf(flat, box);
  it("places every room once, inside the box and apart from the others", () => {
    expect(plan.map((r) => r.name).sort()).toEqual(flat.map((r) => r.name).sort());
    for (const r of plan) {
      expect(r.x).toBeGreaterThanOrEqual(-0.01);
      expect(r.y).toBeGreaterThanOrEqual(-0.01);
      expect(r.x + r.w).toBeLessThanOrEqual(box.w + 0.01);
      expect(r.y + r.h).toBeLessThanOrEqual(box.h + 0.01);
    }
    expect(plan.some((a, i) => plan.slice(i + 1).some((b) => inside(a, b)))).toBe(false);
  });
  it("draws the rooms of the house in proportion to their areas", () => {
    const scale = plan.filter((r) => !r.outside).map((r) => (r.w * r.h) / r.area);
    for (const s of scale) expect(s).toBeCloseTo(scale[0]!, 6);
  });
  it("puts balconies on the edge, and a door in every room but the one people come in by", () => {
    const terrace = plan.find((r) => r.kind === "BALCONY")!;
    expect(terrace.outside).toBe(true);
    expect(terrace.y + terrace.h).toBeCloseTo(box.h, 6);
    expect(plan.filter((r) => !r.door).map((r) => r.name)).toEqual(["ريسبشن"]);
    for (const r of plan) {
      if (!r.door) continue;
      const wall = r.door.side === "top" || r.door.side === "bottom" ? r.w : r.h;
      expect(r.door.at).toBeGreaterThanOrEqual(0);
      expect(r.door.at + r.door.size).toBeLessThanOrEqual(wall + 0.01);
    }
  });
  it("a door never swings through the wall across from it", () => {
    const narrow = planOf(
      [
        { name: "صالة", kind: "RECEPTION", area: 60 },
        { name: "حمام", kind: "BATHROOM", area: 5 },
        { name: "مخزن", kind: "OTHER", area: 4 },
      ],
      { w: 50, h: 48 },
    );
    const doors = narrow.filter((r) => r.door);
    expect(doors.length).toBeGreaterThan(0);
    for (const r of doors) {
      const deep = r.door!.side === "top" || r.door!.side === "bottom" ? r.h : r.w;
      expect(r.door!.size).toBeLessThan(deep);
    }
  });
  it("one room, no rooms, and rooms with no size", () => {
    const [alone, ...others] = planOf([flat[0]!], box);
    expect(others).toEqual([]);
    expect(alone!.door).toBeNull();
    expect(alone!.w).toBeCloseTo(130, 6);
    expect(alone!.h).toBeCloseTo(110, 6);
    expect(planOf([], box)).toEqual([]);
    expect(planOf([{ ...flat[0]!, area: 0 }], box)).toEqual([]);
    expect(planOf([flat[6]!], box)).toEqual([]); // a balcony alone is not a house
    expect(squarify([], { x: 0, y: 0, w: 1, h: 1 })).toEqual([]);
  });
});

describe("roomLabel", () => {
  const room = (name: string, w: number, h: number, more: Partial<PlacedRoom> = {}): PlacedRoom => ({
    name,
    kind: "BATHROOM",
    area: 4,
    x: 10,
    y: 20,
    w,
    h,
    door: null,
    window: null,
    outside: false,
    ...more,
  });
  it("writes the name and the area in the middle of a room with place for them", () => {
    expect(roomLabel(room("غرفة نوم رئيسية", 45, 40))).toEqual({
      x: 32.5,
      y: 40,
      size: 4.1,
      names: ["غرفة نوم رئيسية"],
      area: true,
      turned: false,
    });
  });
  it("breaks a long name over two lines before it cuts it", () => {
    expect(roomLabel(room("الحمام الرئيسي", 16, 20))!.names).toEqual(["الحمام", "الرئيسي"]);
    expect(roomLabel(room("غرفة نوم الضيوف الكبيرة", 24, 20))!.names).toEqual(["غرفة نوم", "الضيوف الكبيرة"]);
    // too low for a second line: smaller letters, then what fits
    expect(roomLabel(room("الحمام الرئيسي", 18, 8))).toMatchObject({ names: ["الحمام الرئيسي"], size: 2.2 });
    expect(roomLabel(room("الحمام الرئيسي", 14, 8))!.names).toEqual([expect.stringMatching(/^الحمام .*…$/)]);
  });
  it("writes along a narrow room, and nothing in one with no place at all", () => {
    expect(roomLabel(room("حمام ضيوف", 6, 24))).toMatchObject({ names: ["حمام ضيوف"], turned: true });
    expect(roomLabel(room("حمام", 8, 12))).toMatchObject({ names: ["حمام"], turned: false });
    expect(roomLabel(room("حمام ضيوف", 7, 9))).toBeNull();
    expect(roomLabel(room("حمام", 4, 4))).toBeNull();
  });
  it("stands beside the swing of the door, inside the room", () => {
    const door = { at: 4, size: 9, hinge: "start" as const };
    const at = (side: "top" | "bottom" | "left" | "right", more = {}) =>
      roomLabel(room("مكتب", 20, 20, { door: { ...door, side }, ...more }))!;
    expect(at("top").y).toBeGreaterThan(30);
    expect(at("bottom").y).toBeLessThan(30);
    expect(at("left").x).toBeGreaterThan(20);
    expect(at("right").x).toBeLessThan(20);
    for (const side of ["top", "bottom", "left", "right"] as const) {
      const l = at(side);
      expect(Math.abs(l.x - 20)).toBeLessThan(10);
      expect(Math.abs(l.y - 30)).toBeLessThan(10);
    }
    // a door at the other end of the wall, or a balcony's sliding one, is not in the way
    expect(at("top", { w: 60, door: { ...door, side: "top" } }).y).toBe(30);
    expect(at("top", { outside: true }).y).toBe(30);
  });
});

describe("planLevels", () => {
  const room = (nameAr: string, length: string, width: string, more: object = {}) => ({
    nameAr,
    kind: "BEDROOM" as const,
    count: 1,
    floors: 1,
    level: null,
    length,
    width,
    height: null,
    tileHeight: null,
    floorArea: null,
    perimeter: null,
    ceilingDrop: "0",
    doorCount: 0,
    doorWidth: "0.9",
    doorHeight: "2.2",
    windowCount: 0,
    windowWidth: "0",
    windowHeight: "0",
    lightPoints: 0,
    socketPoints: 0,
    waterPoints: 0,
    acUnits: 0,
    waterproofHeight: null,
    wallExtra: "0",
    openings: [],
    ...more,
  });
  it("groups the rooms by floor and repeats the ones that are two of a kind", () => {
    const levels = planLevels([
      room("صالة", "5", "4", { level: "الأرضي" }),
      room("نوم", "4", "3", { level: "الأول", count: 2 }),
      room("حمام", "2", "2", { level: "الأول" }),
      room("لسه", "0", "0", { level: "الأول" }),
    ]);
    expect(levels).toEqual([
      { name: "الأرضي", times: 1, total: "20", rooms: [{ name: "صالة", kind: "BEDROOM", area: 20 }] },
      {
        name: "الأول",
        times: 1,
        total: "28",
        rooms: [
          { name: "نوم 1", kind: "BEDROOM", area: 12 },
          { name: "نوم 2", kind: "BEDROOM", area: 12 },
          { name: "حمام", kind: "BEDROOM", area: 4 },
        ],
      },
    ]);
  });
  it("a typical floor is drawn once and says how many there are", () => {
    const [typical] = planLevels([
      ...["صالة", "مطبخ"].map((n) => room(n, "4", "3", { floors: 4 })),
      room("نوم", "4", "3", { floors: 4, count: 2 }),
    ]);
    expect(typical).toMatchObject({ times: 4, total: "48" });
    expect(typical!.rooms.map((r) => r.name)).toEqual(["صالة", "مطبخ", "نوم 1", "نوم 2"]);
    expect([2, 4, 10, 12].map(floorsText)).toEqual(["دورين", "4 أدوار", "10 أدوار", "12 دور"]);
    // four of every room on one floor are drawn, all of them
    const [one] = planLevels(["نوم", "حمام", "بلكونة"].map((n) => room(n, "4", "3", { count: 4 })));
    expect(one).toMatchObject({ times: 1, total: "144" });
    expect(one!.rooms).toHaveLength(12);
  });
  it("a building of a hundred rooms is not drawn", () => {
    expect(planLevels([room("مكتب", "4", "3", { count: 90 }), room("ممر", "4", "3")])).toEqual([]);
  });
});
