import { describe, expect, it } from "vitest";
import { galleryShopUrl, jobShopUrl, matchGalleries, matchPlayers, orderDetail, orderSummary, pageRows, playerSummary, shapeOrder } from "@/lib/captura/shape";

const order = {
  billTo: { firstName: "Pat", lastName: "Parent", email: "Pat@Example.org", phone: "555-0100", address1: "1 Main St" },
  shipTo: { email: "other@example.org", address1: "1 Main St" },
  orders: [
    {
      id: 5001,
      orderDate: "2026-11-02T14:03:00Z",
      orderType: "vando",
      paymentStatus: "processed",
      total: 42.5,
      amountRefunded: 0,
      commission: 6.1,
      shipmentType: "direct",
      galleryOrders: [{ galleryID: 77, title: "Example League Fall 2026", subject: { firstName: "Sam", lastName: "Parent" } }],
      items: [{ name: "(4) Wallets", quantity: 1, type: "product" }, { name: "8x10", quantity: 2 }],
      serviceOrders: [{ status: "shipped", releaseDate: "2026-11-05T00:00:00Z", shipVia: "USPS", trackingNumber: "9400" }, { orderStatus: "new" }],
    },
  ],
};

describe("captura facts for a support reply", () => {
  it("keeps what a reply needs and drops addresses, phones and fees", () => {
    const facts = shapeOrder(order, "5001", "pat@example.org");
    expect(facts.email_matches_customer).toBe(true);
    expect(facts.billed_to).toBe("Pat Parent");
    expect(facts.orders[0]).toMatchObject({
      ordered: "2026-11-02",
      payment: "processed",
      total: "42.5",
      refunded: null,
      gallery: "Example League Fall 2026",
      player: "Sam Parent",
      items: ["(4) Wallets", "2 x 8x10"],
    });
    expect(facts.orders[0].shipments).toEqual([
      { status: "shipped", released_to_lab: "2026-11-05", ship_via: "USPS", tracking: "9400" },
      { status: "new", released_to_lab: null, ship_via: null, tracking: null },
    ]);
    const text = JSON.stringify(facts);
    expect(text).not.toContain("Main St");
    expect(text).not.toContain("555-0100");
    expect(text).not.toContain("commission");
    expect(orderSummary(facts)).toBe("Order 5001: payment processed, shipment shipped, new, same email as the customer.");
  });

  it("flags an order under another email and survives odd shapes", () => {
    expect(shapeOrder(order, "5001", "someone@example.com").email_matches_customer).toBe(false);
    expect(orderSummary(shapeOrder(order, "5001", null))).toContain("under a different email");
    expect(shapeOrder(null, "9", null).orders).toEqual([]);
    expect(shapeOrder({ id: 9, paymentStatus: "refunded", amountRefunded: 10, items: [] }, "9", null).orders[0]).toMatchObject({ payment: "refunded", refunded: "10" });
  });

  it("matches galleries on every word", () => {
    const list = [
      { id: 77, title: "Example League Fall 2026", eventDate: "2026-09-12T00:00:00Z", status: "active" },
      { id: 78, title: "Example League Spring 2026" },
      { id: 79, title: "Other Club Fall 2026" },
      { title: "No id" },
    ];
    expect(matchGalleries(list, "example fall")).toEqual([{ id: "77", title: "Example League Fall 2026", photo_day: "2026-09-12", status: "active" }]);
    expect(matchGalleries(list, "2026", 2)).toHaveLength(2);
    expect(matchGalleries(list, "  ")).toEqual([]);
    expect(matchGalleries("nope", "x")).toEqual([]);
    // The live list call wraps its rows in a page.
    expect(matchGalleries({ data: list, total: 4, start: 1, end: 100 }, "example fall")).toHaveLength(1);
    expect(pageRows({ data: list, total: 4 })).toEqual({ rows: list, total: 4 });
    expect(pageRows(list).total).toBeNull();
  });

  it("finds a player with code, link and team, and never an image count", () => {
    const gallery = {
      title: "Example League Fall 2026",
      groups: [{ id: 1, name: "U10 Red" }],
      subjects: [
        { id: 900, firstName: "Sam", lastName: "Parent", onlineCode: "AB12CD", galleryGroups: [1], images: [1, 2, 3], numImages: 8, email: "pat@example.org", expirationDate: "2027-01-31T00:00:00Z" },
        { id: 901, firstName: "Samantha", lastName: "Parent-Jones", onlineCode: "ZZ99", galleryGroups: [{ id: 1 }] },
        { id: 902, firstName: "José", lastName: "Núñez", onlineCode: "JN01" },
      ],
    };
    const one = matchPlayers(gallery, "77", "Sam Parent", "PAT@example.org");
    expect(one.players).toHaveLength(2);
    expect(one.players[0]).toEqual({ name: "Sam Parent", team: "U10 Red", access_code: "AB12CD", gallery_link: "https://shop.imagequix.com/sAB12CD", expires: "2027-01-31", email_matches_customer: true });
    expect(one.players[1].team).toBe("U10 Red");
    expect(one.gallery_link).toBe("https://shop.imagequix.com/g77");
    expect(JSON.stringify(one)).not.toMatch(/images|numImages/);
    expect(matchPlayers(gallery, "77", "sam parent", ["forms@example.com", "pat@example.org"]).players[0].email_matches_customer).toBe(true);
    expect(matchPlayers(gallery, "77", "jose nunez", null).players[0].access_code).toBe("JN01");
    expect(matchPlayers(gallery, "77", "Nobody", null).players).toEqual([]);
    expect(matchPlayers(gallery, "77", "parent", null, 1)).toMatchObject({ more: 1 });
    expect(playerSummary(matchPlayers(gallery, "77", "jose", null), "jose")).toBe('Player "jose" in Example League Fall 2026: 1 match (José Núñez).');
    expect(playerSummary(matchPlayers(gallery, "77", "x y", null), "x y")).toContain("no match");
  });
});

describe("order detail for the order page", () => {
  const full = {
    billTo: { firstName: "Pat", lastName: "Parent", email: "pat@example.org", phone: "555-0100", address1: "1 Main St", address2: "Apt 2", city: "Exampleville", state: "PA", zip: "19000" },
    shipTo: { firstName: "Pat", lastName: "Parent", address1: "1 Main St", city: "Exampleville", state: "PA", zip: "19000" },
    orders: [
      {
        id: 5001,
        orderDate: "2026-11-02T14:03:00Z",
        orderType: "vando",
        shipmentType: "direct",
        paymentStatus: "processed",
        paymentType: "credit",
        notes: "Please rush",
        subtotal: 40,
        discount: 5,
        discountCode: "FALL5",
        tax: 2.4,
        shipping: 5.1,
        total: 42.5,
        amountRefunded: 0,
        commission: 6.1,
        processingFee: 6.1,
        transactionFee: 0.3,
        netPay: 30,
        payDate: "2026-11-09T00:00:00Z",
        galleryOrders: [{ galleryID: 77, priceSheetName: "Fall", gallery: { id: 77, title: "Example League Fall 2026" }, subject: { firstName: "Sam", lastName: "Parent" } }],
        items: [
          {
            name: "Package A",
            quantity: 1,
            unitPrice: 30,
            total: 30,
            items: [{ name: "8x10", quantity: 2, collectionImages: [{ origName: "IMG_0001.jpg" }] }, { name: "Wallets", quantity: 1, collectionImages: [{ origName: "IMG_0001.jpg" }] }],
            options: [{ name: "Name on photo", value: "Sam" }],
          },
          { catalogProduct: { name: "Digital download" }, quantity: 1, total: 10 },
        ],
        serviceOrders: [{ name: "Lab", status: "shipped", labOrderID: "L-9", releaseDate: "2026-11-05T00:00:00Z", shipVia: "USPS", trackingNumber: "9400" }],
      },
    ],
  };

  it("keeps who bought it, what was bought and where it stands", () => {
    const d = orderDetail(full, "5001")!;
    expect(d.bill_to).toEqual({ name: "Pat Parent", email: "pat@example.org", phone: "555-0100", address: ["1 Main St", "Apt 2", "Exampleville, PA 19000"] });
    expect(d.ship_to.address).toEqual(["1 Main St", "Exampleville, PA 19000"]);
    const o = d.orders[0];
    expect(o).toMatchObject({ id: "5001", ordered: "2026-11-02", payment_status: "processed", payment_type: "credit", notes: "Please rush", subtotal: 40, discount: 5, discount_code: "FALL5", total: 42.5, refunded: 0, fees: 6.4, net_pay: 30, pay_date: "2026-11-09" });
    expect(o.galleries).toEqual([{ id: "77", title: "Example League Fall 2026", player: "Sam Parent", price_sheet: "Fall" }]);
    expect(o.items[0]).toMatchObject({ name: "Package A", quantity: 1, total: 30, contains: ["2 x 8x10", "Wallets"], images: ["IMG_0001.jpg"], options: ["Name on photo: Sam"] });
    expect(o.items[1].name).toBe("Digital download");
    expect(o.shipments).toEqual([{ name: "Lab", status: "shipped", lab_order: "L-9", released_to_lab: "2026-11-05", ship_via: "USPS", tracking: "9400" }]);
  });

  it("answers null for nothing and survives a bare order", () => {
    expect(orderDetail(null, "1")).toBeNull();
    expect(orderDetail({ orders: [] }, "1")).toBeNull();
    const bare = orderDetail({ id: 9, total: 12, items: [] }, "9")!;
    expect(bare.orders).toHaveLength(1);
    expect(bare.bill_to).toEqual({ name: null, email: null, phone: null, address: [] });
  });
});

describe("shop link for a job", () => {
  it("comes from the gallery number when none was entered", () => {
    expect(jobShopUrl({ captura_gallery_id: 1001523279, online_shop_url: null })).toBe("https://shop.imagequix.com/g1001523279");
    expect(jobShopUrl({ captura_gallery_id: 1001523279, online_shop_url: "  " })).toBe("https://shop.imagequix.com/g1001523279");
  });
  it("keeps a link entered by hand", () => {
    expect(jobShopUrl({ captura_gallery_id: 77, online_shop_url: "https://shop.example.com/a" })).toBe("https://shop.example.com/a");
  });
  it("is empty with no gallery and no link", () => {
    expect(jobShopUrl(null)).toBeNull();
    expect(jobShopUrl({ captura_gallery_id: null, online_shop_url: null })).toBeNull();
    expect(galleryShopUrl("abc")).toBeNull();
  });
});
