<h1 align="center">Agent Orbs</h1>

<p align="center">
  <em>See what every Claude Code agent is doing, right above the message box.</em>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Claude%20Code-mod-D97757?style=flat-square&labelColor=2b2b2b&logo=claude&logoColor=white" alt="Claude Code mod">
  <img src="https://img.shields.io/badge/license-MIT-D97757?style=flat-square&labelColor=2b2b2b" alt="MIT license">
  <img src="https://img.shields.io/badge/runs%20in-desktop%20%2B%20terminal-D97757?style=flat-square&labelColor=2b2b2b" alt="Runs in the desktop app and the terminal">
</p>

<p align="center">
  <img src="images/demo.gif" width="856" alt="Four agents at work: each has a glowing orb, its current step, a progress bar and a timer. One turns amber to ask for approval, then all turn green.">
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#what-the-orbs-mean">Orbs</a> ·
  <a href="#commands">Commands</a> ·
  <a href="#all-your-chats-in-one-place">All chats</a> ·
  <a href="#update">Update</a> ·
  <a href="#faq">FAQ</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#credits">Credits</a>
</p>

---

## What it does

- **Shows every agent** with its current step, model, progress and time.
- **Tells you who needs you:** an agent waiting for approval turns amber.
- **Covers all your chats**, if you want, in one overview.
- **Stays out of the way:** it appears when agents start and clears with your next message once they're done.
- **Keeps your data** on your computer.

## Install

You need Claude Code 2.1.293 or newer. In the Claude desktop app, open the **Code** tab, then:

1. Click **+** beside the message box, then **Plugins** (or **Add plugins**), then **Add marketplace**, and enter `rnrepo/agent-orbs`.
2. Choose **Add plugin** for `agent-orbs`, then open a new chat.

Or from a terminal, if you have the Claude Code CLI:

```
claude plugin install agent-orbs --marketplace rnrepo/agent-orbs
```

Then type `/orbs demo` to see it without starting any agents.

## What the orbs mean

| | State | Meaning |
|:-:|---|---|
| <img src="images/working.gif" width="36" alt="Orange orb"> | **Working** | The row shows the agent's current step, or the tool it is using |
| <img src="images/asking.gif" width="36" alt="Amber question mark"> | **Needs you** | The agent is waiting for your approval |
| <img src="images/failed.gif" width="36" alt="Red cross"> | **Failed** | The agent failed or was stopped |
| <img src="images/done.gif" width="36" alt="Green tick"> | **Done** | The agent finished. It stays until your next message |

A `~` before a percentage means it is an estimate. See the [FAQ](#faq).

## Commands

| Command | What it does |
|---|---|
| `/orbs` | Hide the bar, or bring it back |
| `/orbs demo` | Preview every state |
| `/orbs all` | Show the agents of your other open chats here too |
| `/orbs mine` | Go back to this chat's agents only |

## All your chats in one place

<p align="center">
  <img src="images/chats.png" width="856" alt="Four chats in one bar, each with its own progress and agents">
</p>

Type `/orbs all` in the chat you want to use as your overview. This chat stays on top, followed by the ones that need you. Up to 5 other chats are drawn and the rest are counted. A chat shows up once it has Agent Orbs loaded and you have sent it a message.

## Update

In the app, click **+**, then **Plugins**, then **Manage plugins**. Or from a terminal:

```
claude plugin marketplace update agent-orbs
claude plugin update agent-orbs@agent-orbs
```

Then open a new chat.

**Automatic updates:** in the Claude Code terminal, type `/plugin`, open **Marketplaces**, select **agent-orbs**, then **Enable auto-update**.

To hear about new versions, choose **Watch** > **Custom** > **Releases** at the top of this page.

## FAQ

<details>
<summary><strong>I installed it and see nothing. What's wrong?</strong></summary>

The bar only appears while there are agents to show. Open a new chat and type `/orbs demo`. If nothing shows, check that `claude --version` says 2.1.293 or newer.

</details>

<details>
<summary><strong>Does it use my tokens?</strong></summary>

A few. Drawing the bar uses none, but the mod gives Claude two small tools, `progress` and `step`, so agents can report how far they are. Their descriptions and calls count toward your usage.

</details>

<details>
<summary><strong>Why does a percentage start with <code>~</code>?</strong></summary>

That agent hasn't reported any steps, so its progress is estimated from the time. It never goes over 95% until the agent finishes.

</details>

<details>
<summary><strong>I have a lot of agents. Do they all fit?</strong></summary>

Up to 6 agents each get a row. With more, 5 are drawn and the rest are counted.

</details>

<details>
<summary><strong>Can I approve an agent from the bar?</strong></summary>

No. The bar shows who is waiting; you answer in Claude Code's own prompt.

</details>

<details>
<summary><strong>Can I stop the motion?</strong></summary>

Not yet. The orbs keep moving even if your system is set to reduce motion. `/orbs` hides the bar.

</details>

<details>
<summary><strong>Does it work in the terminal?</strong></summary>

Yes, as a plain text bar without the orbs. The mod is made for the desktop app.

</details>

## Privacy

Nothing leaves your computer, and the mod makes no network requests.

To share progress between chats, it keeps each chat's name (or its folder's name), its agents' names, models, steps and tools, and their progress in its own local storage. This is removed when the chat closes. After a crash, the first chat you open a day or more later removes it. Only the chat's name and its `/orbs all` setting are kept, so they survive a restart.

## Uninstall

```
claude plugin uninstall agent-orbs@agent-orbs
claude plugin marketplace remove agent-orbs
```

In the app, use **+** > **Plugins** > **Manage plugins**.

## Development

| File | What it holds |
|---|---|
| `hooks/register.tsx` | Entry point: follows Claude's turns |
| `hooks/bar.tsx` | Events, commands, tools and the bar itself |
| `hooks/crew.ts`, `hooks/chats.ts` | What the bar says about agents and about other chats |
| `hooks/draw.ts`, `hooks/signs.ts` | The drawings and the orb animations |

```
claude plugin validate .
claude plugin test .
```

Bug reports and ideas are welcome in [Issues](https://github.com/rnrepo/agent-orbs/issues). Built and tested with Claude Code 2.1.358 on Windows.

## Credits

Agent Orbs is an edited version of [savvy-progress](https://github.com/JohnnyVizz/claude-kit/tree/main/plugins/savvy-progress) by [JohnnyVizz](https://github.com/JohnnyVizz), used under the MIT License. The orbs, the agent rows inside the bar and the all-chats view were added here. The way the bar changes colour was inspired by plan-progress from [zycck/claude-mods](https://github.com/zycck/claude-mods); none of its code is used.

Built with [Claude Code](https://claude.com/claude-code).

This is an unofficial community project, not affiliated with Anthropic.

## License

[MIT](LICENSE)
