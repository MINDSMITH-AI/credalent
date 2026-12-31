# ADR-011: Dev AI runs in UAE North, with gpt-main on Global Standard

- **Status:** Accepted, 19 Nov 2026. Amended by [ADR-017](ADR-017-environments-and-telemetry.md) (non-prod), 29 Nov 2026: the Global Standard exception covers non-prod (dev and test). Amended 10 Dec 2026 (AIV-P1-460): dev may hold real data, and the owner accepted that real CVs on dev may be inferred outside the region (last consequence below)
- **Ticket:** AIV-P0-034

## Context

`@credalent/ai` (AIV-P0-027) calls two deployments, `gpt-main` (gpt-4.1-mini) and `embedding-main` (text-embedding-3-large), on an Azure AI resource. Dev lives in Medvya's resource group in Central India ([ADR-008](ADR-008-dev-environment-shares-medvya-dev.md)), and the dev cost rule is pay-as-you-go, cheapest tier.

On 19 Nov 2026 (`az cognitiveservices model list`), Central India offered gpt-4.1-mini only as Global Provisioned (reserved throughput, billed per hour) and no embedding model at all. UAE North offered gpt-4.1-mini only as Global Standard, which is pay per token but may run inference in any Azure region. It offered text-embedding-3-large as regional Standard.

AGENTS.md 1.10 forbids inference outside the region without an ADR.

## Decision

1. The dev AI resource `ai-aivera-dev-<6 chars>` (kind AIServices, S0) is in UAE North, in Credalent's own resource group `rg-aivera-ai-dev`, declared in `infra/modules/ai.bicep`. It is not in Medvya's group: that group's policy `allowed-locations-in` allows Central India and South India only, and the policy stays as it is.
2. `gpt-main` is gpt-4.1-mini on **Global Standard**. This is an exception to AGENTS.md 1.10 for **dev only**. It was accepted because dev held synthetic data only; since 10 Dec 2026 dev may hold real CVs ([ADR-008](ADR-008-dev-environment-shares-medvya-dev.md), owner decision), and the owner accepted the exception for real CVs too (10 Dec 2026, below). `embedding-main` is text-embedding-3-large on regional Standard (**amended in AIV-P1-794, 31 Dec 2026:** no code calls it any more, [ADR-006](ADR-006-ai-on-azure-foundry.md) point 1; the owner removes it). **Amended in AIV-P1-075 (25 Nov 2026):** `gpt-judge` is gpt-4.1 on Global Standard on dev, for the eval harness's judge only (task `evals.judge`), under the same exception; the pilot's `gpt-judge` is gpt-4.1-mini on regional Standard until gpt-4.1 is offered on Standard in UAE North.
3. There are no keys (`disableLocalAuth`). The web app's identity `id-aivera-dev` has Cognitive Services OpenAI User on this account only, and since AIV-P1-135 Cognitive Services User on it too, for Document Intelligence (shared with the worker).

## Consequences

- Dev AI costs cents a month at dev volume, with no reserved capacity.
- **The pilot cannot copy this.** It needs an in-region chat deployment: regional Standard if UAE North adds it for the chosen model, Provisioned if not, or a new ADR. That decision belongs to the launch epic AIV-P5-E03 (#34).
- Prompts sent to Azure OpenAI may be kept for abuse monitoring under Microsoft's terms. That was harmless with synthetic data; with real CVs on dev it applies to them, and the pilot must review it.
- **Accepted by the owner (AIV-P1-460, 10 Dec 2026): "yes, accept the region inference".** Dev may hold real CVs, and `gpt-main` on Global Standard may infer outside UAE North, so real CVs on dev are processed by an AI deployment outside the region, and Microsoft may keep the prompts for abuse monitoring. AGENTS.md 1.10's dev exception stands for real CVs. The pilot is unchanged: regional deployments only. **Still an open point for the owner:** the External ID directory data, which sits in Europe (ADR-017 point 3) and now holds real recruiters' sign-ins on dev. The `data=synthetic` tag on dev (ADR-017 table, infra) is not changed here; the tag change is infra follow-up work.
