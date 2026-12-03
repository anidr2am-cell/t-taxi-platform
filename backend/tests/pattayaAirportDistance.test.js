const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  PattayaAirportDistanceService,
  blocksFor,
  BKK,
  PATTAYA_CENTRE,
} = require("../src/services/pattayaAirportDistance.service");
const Road = require("../src/services/roadDistance.service"),
  Pricing = require("../src/services/pricing.service");
const airport = { airport_iata: "BKK", fare_location_code: "BKK" },
  pattaya = { fare_location_code: "PATTAYA" },
  base = {
    currency: "THB",
    totalAmount: 1000,
    chargeItems: [{ chargeType: "VEHICLE_BASE", amount: 1000 }],
  };
for (const [extra, fee] of [
  [-20000, 0],
  [0, 0],
  [1, 0],
  [4999, 0],
  [5000, 100],
  [5001, 100],
  [9999, 100],
  [10000, 200],
  [14999, 200],
  [15000, 300],
  [29100, 500],
  [30000, 600],
])
  test(`complete 5km blocks ${extra}m -> ${fee}`, () =>
    assert.equal(blocksFor(121600 + extra, 121600) * 100, fee));
function policy(meters = 150700) {
  let calls = [];
  const road = {
    async meters(a, b) {
      calls.push({ a, b });
      return calls.length === 1 ? 121600 : meters;
    },
  };
  return { service: new PattayaAirportDistanceService(road), calls };
}
test("shorter fare never discounted; complete distance charge is per car and additive to options", async () => {
  let p = policy(100000);
  let q = await p.service.apply(
    base,
    { destinationLat: 12.9, destinationLng: 101 },
    airport,
    pattaya,
  );
  assert.equal(q.totalAmount, 1000);
  assert.equal(q.chargeItems.length, 1);
  p = policy();
  q = await p.service.apply(
    {
      ...base,
      totalAmount: 1100,
      chargeItems: [
        ...base.chargeItems,
        { chargeType: "NAME_SIGN", amount: 100 },
      ],
    },
    { vehicleCount: 2, originLat: 12.7, originLng: 101.05 },
    pattaya,
    airport,
  );
  assert.equal(q.totalAmount, 2100);
  assert.equal(q.distanceAdjustment.amountPerVehicle, 500);
  assert.equal(q.chargeItems.at(-1).amount, 1000);
  assert.equal(q.chargeItems.at(-1).quantity, 10);
  assert.deepEqual(p.calls[0], { a: BKK, b: PATTAYA_CENTRE });
  assert.deepEqual(p.calls[1].b, BKK);
});
test("scope includes Pattaya-shared golf belt/Siracha but excludes DMK/Bangkok and other regions", async () => {
  const p = policy();
  assert(
    p.service.applies(airport, {
      code: "GOLF_BELT",
      fare_location_code: "PATTAYA",
    }),
  );
  assert(
    p.service.applies(
      { code: "SIRACHA", fare_location_code: "PATTAYA" },
      airport,
    ),
  );
  assert(!p.service.applies({ airport_iata: "DMK" }, pattaya));
  assert(!p.service.applies({ fare_location_code: "BANGKOK" }, airport));
  assert.equal(
    await p.service.apply(base, {}, airport, { fare_location_code: "RAYONG" }),
    base,
  );
  assert.equal(p.calls.length, 0);
});
test("routing failure/invalid distance requires inquiry, never base fare", async () => {
  for (const road of [
    {
      async meters() {
        throw Error("private provider details");
      },
    },
    {
      async meters() {
        return NaN;
      },
    },
  ]) {
    await assert.rejects(
      () =>
        new PattayaAirportDistanceService(road).apply(
          base,
          {},
          airport,
          pattaya,
        ),
      (e) =>
        e.errorCode === "INQUIRY_REQUIRED" &&
        e.statusCode === 422 &&
        !e.message.includes("private"),
    );
  }
});
test("Google adapter verifies meter units and shares only in-flight calls without logging/retaining key or data", async () => {
  let calls = 0,
    resolve;
  const gate = new Promise((r) => (resolve = r));
  const road = new Road("test-secret", {
    fetchFn: async (url, options) => {
      calls++;
      assert.equal(
        url,
        "https://routes.googleapis.com/directions/v2:computeRoutes",
      );
      assert.equal(
        JSON.parse(options.body).routingPreference,
        "TRAFFIC_UNAWARE",
      );
      assert.equal(
        options.headers["X-Goog-FieldMask"],
        "routes.distanceMeters",
      );
      await gate;
      return {
        ok: true,
        json: async () => ({ routes: [{ distanceMeters: 121600 }] }),
      };
    },
  });
  const a = road.meters(BKK, PATTAYA_CENTRE),
    b = road.meters(BKK, PATTAYA_CENTRE);
  resolve();
  assert.deepEqual(await Promise.all([a, b]), [121600, 121600]);
  assert.equal(calls, 1);
  await road.meters(BKK, PATTAYA_CENTRE);
  assert.equal(calls, 2);
});
for (const response of [
  { ok: false },
  { ok: true, json: async () => ({ routes: [] }) },
  { ok: true, json: async () => ({ routes: [{ distanceMeters: -1 }] }) },
])
  test("provider invalid response cannot silently become zero", async () => {
    const road = new Road("test", { fetchFn: async () => response });
    await assert.rejects(() => road.meters(BKK, PATTAYA_CENTRE), {
      errorCode: "INQUIRY_REQUIRED",
    });
  });
function pricing(regionalFare = false) {
  const s = new Pricing(
    {},
    { findByCode: async (code) => ({ id: code === "BKK" ? 1 : 2 }) },
    {},
    {},
    {},
    { findTypeByCode: async (code) => ({ id: 1, code }) },
  );
  s.pricingRegionRepository = {
    list: async () => [
      {
        code: "BKK",
        airport_iata: "BKK",
        fare_location_code: "BKK",
        is_active: 1,
        priority: 100,
        geometry: {
          type: "Circle",
          lat: 13.689999,
          lng: 100.747924,
          radiusKm: 2,
        },
      },
      {
        code: "PATTAYA",
        fare_location_code: "PATTAYA",
        is_active: 1,
        priority: 1,
        geometry: { type: "Circle", lat: 12.936, lng: 100.886, radiusKm: 100 },
      },
    ],
    findFare: async () =>
      regionalFare ? { id: 3, price: 1000, currency: "THB" } : null,
  };
  s.resolveServiceType = async (code) => ({ id: 1, code });
  s.computeQuote = async () => ({
    currency: "THB",
    totalAmount: 1000,
    chargeItems: [
      {
        chargeType: "VEHICLE_BASE",
        amount: 1000,
        quantity: 1,
        unitPrice: 1000,
      },
    ],
  });
  s.appendPolicyChargeItems = async (q) => ({
    ...q,
    totalAmount: q.baseAmount,
  });
  return s;
}
for (const regionalFare of [false, true])
  test(
    "pricing integration applies new surcharge once and keeps disabled/landing/golf paths unchanged " +
      regionalFare,
    async () => {
      const s = pricing(regionalFare),
        input = {
          serviceTypeCode: "AIRPORT_PICKUP",
          vehicleTypeCode: "SEDAN",
          originAirportIata: "BKK",
          destinationLat: 12.71,
          destinationLng: 101.05,
        };
      assert.equal((await s.calculate(input)).totalAmount, 1000);
      s.pattayaAirportDistanceService = policy().service;
      assert.equal((await s.calculate(input)).totalAmount, 1500);
      s.legacyCalculate = async () => ({ totalAmount: 1000 });
      assert.equal((await s.calculateRegisteredRoute(input)).totalAmount, 1000);
      s.golfPricingService = { calculate: async () => ({ totalAmount: 1600 }) };
      assert.equal(
        (await s.calculate({ ...input, serviceTypeCode: "GOLF_TRANSFER" }))
          .totalAmount,
        1600,
      );
    },
  );

test("all vehicle cards add the same complete-block fee; airport pin is canonical", async () => {
  for (const amount of [1000, 1300, 1700]) {
    const p = policy();
    const quote = await p.service.apply({...base, totalAmount: amount},
      {originAirportIata:'BKK', destinationLat:12.71,destinationLng:101.05},airport,pattaya);
    assert.equal(quote.totalAmount,amount+500);
    assert.deepEqual(p.calls[1].a,BKK);
    assert.equal(quote.chargeItems.at(-1).amount,500);
  }
});
test("missing or invalid actual destination does not yield an unsurcharged quote", async () => {
  const road = new Road('test',{fetchFn:async()=>({ok:true,json:async()=>({routes:[{distanceMeters:121600}]})})});
  await assert.rejects(()=>new PattayaAirportDistanceService(road).apply(base,{},airport,pattaya),{errorCode:'INQUIRY_REQUIRED'});
});
