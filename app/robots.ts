import type { MetadataRoute } from "next";

/** Sistema de uso pessoal: só a vitrine do catálogo pode aparecer em buscador. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: ["/vitrine/"], disallow: ["/"] } };
}
