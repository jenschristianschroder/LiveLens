import { ChevronDown, Coins } from "lucide-react";
import { dollars, liveRates, type Costs, type Source } from "@/lib/cost";

function totalCost(cost: Costs) {
  const total = cost.live + cost.mini + cost.astra;
  const missing = cost.missing.live + cost.missing.mini + cost.missing.astra;
  return { missing, amount: total === 0 && missing ? "—" : dollars(total) };
}

export function CameraCost({ cost }: { cost: Costs }) {
  const { missing, amount } = totalCost(cost);
  return (
    <button
      className="camera-cost"
      aria-controls="cost-breakdown"
      title="Show cost breakdown"
      onClick={() => {
        const details = document.getElementById(
          "cost-breakdown",
        ) as HTMLDetailsElement;
        details.open = true;
        details.scrollIntoView({ block: "center" });
        details.querySelector("summary")?.focus({ preventScroll: true });
      }}
    >
      <Coins size={14} />
      {missing ? "Partial" : "Est."} {amount}
      <ChevronDown size={14} />
    </button>
  );
}

export function CostSummary({
  cost,
  compare = false,
}: {
  cost: Costs;
  compare?: boolean;
}) {
  const { missing, amount: total } = totalCost(cost);
  const amount = (source: Source) =>
    cost.missing[source] && cost[source] === 0 ? "—" : dollars(cost[source]);
  return (
    <section className="cost" aria-label="Estimated API cost">
      <details id="cost-breakdown">
        <summary>
          <span className="cost-title">
            <Coins size={16} />
            Estimated cost <strong>{total}</strong>
          </span>
          <span className="cost-parts">
            <span>
              Live <b>{amount("live")}</b>
            </span>
            <span>
              {compare ? "Snapshots" : "Sampled"} <b>{amount("mini")}</b>
            </span>
            {!compare && (
              <span>
                Reviews <b>{amount("astra")}</b>
              </span>
            )}
          </span>
          <ChevronDown className="cost-toggle" size={16} />
        </summary>
        <p>
          Estimated OpenAI charges in USD since you opened this page. Stopping
          the camera or clearing results keeps the total. Leaving or reloading
          resets it.
        </p>
        <p>
          GPT-Live costs ${liveRates.voice.toFixed(2)}/min plus $
          {liveRates.video.toFixed(2)}/min while sharing video, including time
          between {compare ? "trials" : "checks"}. Each connection starts with{" "}
          {liveRates.initialSeconds} seconds of voice charges credited toward
          that session.
        </p>
        <p>
          {compare
            ? "Snapshots use GPT-5.4 mini."
            : "Sampled checks use GPT-5.4 mini and deeper reviews use GPT-6.3 Astra."}{" "}
          Estimates use reported tokens at{" "}
          <a
            href="https://developers.openai.com/api/docs/pricing/"
            target="_blank"
            rel="noopener noreferrer"
          >
            standard rates
          </a>
          . Failed or interrupted requests may still be billed.
        </p>
      </details>
      {missing > 0 && (
        <p className="cost-warning">
          Partial estimate · Usage unavailable for {missing}{" "}
          {missing === 1 ? "response" : "responses"}.
        </p>
      )}
    </section>
  );
}
