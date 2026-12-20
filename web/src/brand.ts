// Product name, links and landing-page plans, in one place so the UI is easy to rebrand.
export const brand = {
  name: "Quickeefly",
  tagline: "Web search API for AI agents",
  docsUrl: "/docs",
  specUrl: "/openapi.json",
};

export interface Plan {
  name: string;
  blurb: string;
  price: string;
  features: string[];
  highlight?: boolean;
}

// Shown on the landing page only. The API does not meter or bill by plan:
// change these to match how you actually offer the service.
export const plans: Plan[] = [
  { name: "Free", blurb: "Perfect for getting started", price: "$0", features: ["100 searches/month", "Basic features"] },
  { name: "Pro", blurb: "For growing projects", price: "$49", features: ["10,000 searches/month", "Advanced features"], highlight: true },
  { name: "Business", blurb: "For high usage", price: "$299", features: ["100K searches/month", "Priority support"] },
];
