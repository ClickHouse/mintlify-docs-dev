import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";

const navigation = [
  {
    label: "Home",
    items: [{ label: "Home", link: "/" }],
  },
  {
    label: "Databases",
    items: [
      {
        label: "ClickHouse",
        section: true,
        items: [
          {
            label: "Get started",
            items: [{ label: "Start overview", link: "/get-started" }],
          },
          {
            label: "Guides",
            items: [{ label: "Guides overview", link: "/guides" }],
          },
          {
            label: "Concepts",
            items: [{ label: "Concepts overview", link: "/concepts" }],
          },
          {
            label: "Reference",
            items: [
              { label: "Reference home", link: "/reference/home" },
            ],
          },
        ],
      },
    ],
  },
];

const localizedNavigation = [
  {
    label: "Inicio",
    items: [{ label: "Inicio", link: "/es/" }],
  },
  {
    label: "Bases de datos",
    items: [
      {
        label: "Primeros pasos",
        items: [
          {
            label: "ClickHouse Cloud",
            items: [
              { label: "Resumen de Cloud", link: "/es/get-started/cloud" },
            ],
          },
          {
            label: "Autogestionado",
            items: [
              {
                label: "Resumen autogestionado",
                link: "/es/get-started/self-managed",
              },
            ],
          },
        ],
      },
      {
        label: "Guías",
        items: [{ label: "Resumen de guías", link: "/es/guides" }],
      },
    ],
  },
];

test("sidebar rails are scoped to the active Database menu entry", async () => {
  const server = await createServer({
    base: "/docs",
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  });

  try {
    const { buildRailFromConfig, sectionsFromConfig } =
      await server.ssrLoadModule("/src/lib/sidebar-lazy.ts");

    for (const [path, expected] of [
      ["/get-started", "Start overview"],
      ["/guides", "Guides overview"],
      ["/concepts", "Concepts overview"],
      ["/reference/home", "Reference home"],
    ]) {
      const withoutBase = buildRailFromConfig(navigation, path);
      const withBase = buildRailFromConfig(navigation, `/docs${path}`);

      assert.deepEqual(
        withoutBase.map((item: { label: string }) => item.label),
        [expected],
      );
      assert.deepEqual(
        withBase.map((item: { label: string }) => item.label),
        [expected],
      );
    }

    const localizedRail = buildRailFromConfig(
      localizedNavigation,
      "/docs/es/get-started/cloud",
    );
    assert.deepEqual(
      localizedRail.map((item: { label: string }) => item.label),
      ["ClickHouse Cloud", "Autogestionado"],
    );

    assert.equal(sectionsFromConfig(navigation, "/docs/")[0].href, "/docs");
  } finally {
    await server.close();
  }
});
