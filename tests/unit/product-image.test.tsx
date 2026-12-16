import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ProductImage } from "@/components/ui/product-image";

afterEach(cleanup);

const shapes = {
  "tall bottle": { src: "/catalog/a.webp", width: 300, height: 1200 },
  "wide pack": { src: "/catalog/b.webp", width: 1600, height: 500 },
  square: { src: "/catalog/c.webp", width: 800, height: 800 },
};

describe("ProductImage", () => {
  it.each(Object.entries(shapes))(
    "contains a %s without cropping, stretching or transforms",
    (_, image) => {
      render(<ProductImage image={image} alt="Pack" sizes="200px" />);
      const slot = screen.getByTestId("product-image");
      const img = screen.getByRole("img", { name: "Pack" });
      expect(slot.className).toContain("aspect-square");
      expect(slot.dataset.fit).toBe("contain");
      expect(img.className).toContain("object-contain");
      expect(img.className).not.toMatch(/object-cover|scale-|translate-|-m[xytrbl]?-/);
      expect(img.getAttribute("sizes")).toBe("200px");
    },
  );

  it("uses cover only when asked (lifestyle photography)", () => {
    render(<ProductImage image={shapes.square} alt="Dish" sizes="64px" fit="cover" />);
    expect(screen.getByRole("img", { name: "Dish" }).className).toContain("object-cover");
  });

  it("keeps the slot size when there is no image and shows a neutral placeholder", () => {
    render(<ProductImage image={null} alt="Missing" sizes="200px" />);
    expect(screen.getByTestId("product-image").className).toContain("aspect-square");
    expect(screen.getByRole("img", { name: "Missing" }).tagName).toBe("DIV");
  });
});
