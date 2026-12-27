import { describe, expect, it } from "vitest";
import { absolutePublicUrl, getPublicMetadataOrigin, publicMetadataBase, publicShareImage } from "@/lib/config/public-metadata";

describe("public metadata origin", () => {
  it("prefers NEXT_PUBLIC_APP_URL over VERCEL_PROJECT_PRODUCTION_URL", () => {
    expect(
      getPublicMetadataOrigin({
        NODE_ENV: "production",
        NEXT_PUBLIC_APP_URL: "https://workspace.example/",
        VERCEL_PROJECT_PRODUCTION_URL: "deploy.example.test",
      }),
    ).toBe("https://workspace.example");
  });

  it("falls back to VERCEL_PROJECT_PRODUCTION_URL in production when NEXT_PUBLIC_APP_URL is unset", () => {
    expect(
      getPublicMetadataOrigin({
        NODE_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "  deploy.example.test  ",
      }),
    ).toBe("https://deploy.example.test");
  });

  it("returns undefined for malformed VERCEL_PROJECT_PRODUCTION_URL values", () => {
    for (const value of ["", "   ", "https://deploy.example.test", "deploy.example.test path", "http://[bad", "user:pass@deploy.example.test", "bad::host"]) {
      expect(
        getPublicMetadataOrigin({
          NODE_ENV: "production",
          VERCEL_PROJECT_PRODUCTION_URL: value,
        }),
      ).toBeUndefined();
    }
  });

  it("returns undefined when both origins are unset in production", () => {
    expect(getPublicMetadataOrigin({ NODE_ENV: "production" })).toBeUndefined();
  });

  it("builds absolute URLs, metadataBase, and share images from the production fallback", () => {
    const env = { NODE_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "deploy.example.test" };
    expect(absolutePublicUrl("/sitemap.xml", env)).toBe("https://deploy.example.test/sitemap.xml");
    expect(publicMetadataBase(env)?.origin).toBe("https://deploy.example.test");
    expect(publicShareImage(env)).toMatchObject({
      url: "https://deploy.example.test/share-image",
      width: 1200,
      height: 630,
    });
  });
});
