// Unit tests — two-layer leakage filter + source classification (spec 01 §3, 02 §1.1).
import { describe, it, expect } from "vitest";
import {
  isLeakageUrl,
  isLeakageContent,
  classifySource,
  sourceWeight,
} from "../leakage";

describe("isLeakageUrl (L1)", () => {
  it("blocks regulator and fact-check domains", () => {
    expect(isLeakageUrl("https://www.asa.org.uk/rulings/abc.html")).toBe(true);
    expect(isLeakageUrl("https://www.snopes.com/fact-check/goldfish/")).toBe(true);
    expect(isLeakageUrl("https://www.politifact.com/factchecks/x/")).toBe(true);
    expect(isLeakageUrl("https://fullfact.org/health/attention-span/")).toBe(true);
    expect(isLeakageUrl("https://www.ftc.gov/news-events/news/press-releases")).toBe(true);
  });

  it("blocks fact-check paths on news domains, keeps their news pages", () => {
    expect(isLeakageUrl("https://www.reuters.com/fact-check/goldfish-123/")).toBe(true);
    expect(isLeakageUrl("https://www.reuters.com/technology/ai-2026/")).toBe(false);
    expect(isLeakageUrl("https://www.bbc.com/news/reality_check/xyz")).toBe(true);
    expect(isLeakageUrl("https://www.bbc.com/news/health-38896790")).toBe(false);
  });

  it("does not block ordinary sources", () => {
    expect(isLeakageUrl("https://time.com/3858309/attention-spans-goldfish/")).toBe(false);
    expect(isLeakageUrl("https://www.theguardian.com/science/2015/attention")).toBe(false);
  });
});

describe("isLeakageContent (L2)", () => {
  it("drops documents that cite rulings or fact-checks", () => {
    expect(isLeakageContent("The ASA upheld the complaint about the ad.")).toBe(true);
    expect(isLeakageContent("We rate this claim mostly false.")).toBe(true);
    expect(isLeakageContent("According to the AVeriTeC dataset...")).toBe(true);
    expect(isLeakageContent("The survey of 2000 participants found...")).toBe(false);
  });
});

describe("classifySource", () => {
  it("classifies primary vs secondary deterministically", () => {
    expect(classifySource("https://doi.org/10.1000/xyz")).toBe("primary");
    expect(classifySource("https://pubmed.ncbi.nlm.nih.gov/123/")).toBe("primary");
    expect(classifySource("https://www.gov.uk/guidance/green-claims")).toBe("primary");
    expect(classifySource("https://www.bbc.com/news/health-38896790")).toBe("secondary");
    expect(classifySource("https://time.com/3858309/attention-spans-goldfish")).toBe("secondary");
    expect(sourceWeight("primary")).toBe(1.0);
    expect(sourceWeight("secondary")).toBe(0.5);
    expect(sourceWeight("unfetchable")).toBe(0.0);
  });
});
