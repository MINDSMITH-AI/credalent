# AgentBar

Every screen is also an agent conversation: the bar under the page header offers two prompts for this page and names the tools that do the same work over MCP.

You provide: up to two suggested prompts written as the person would ask them, and the tool names (`cr-tool`, mono) that back this screen's primary actions.

- Violet (`ai-*`) is reserved for the assistant, so the bar is the only violet block on a page besides assistant suggestions.
- Tool names are the real MCP tool names, never invented labels. A screen with no tool yet shows prompts only.
- Anything the assistant or an agent changes goes through PreviewConfirm. The person confirms.
- The UI and the agent show the same numbers in the same grammar: backed score first, claim range second.
- **Dismiss and bring back:** closing removes the bar with no empty gap, moves focus to an "Ask Credalent" button in the page header's actions and announces where it went. That button restores the bar and focuses its first prompt. One choice per person, for every page (a flag cookie, no personal data), read on the server so a hidden bar never flashes.
