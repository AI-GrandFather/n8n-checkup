# n8n-checkup

**Find out what will go wrong in an n8n workflow, before your client does.** Drop in the file, get a plain list of what to fix and how.

**[Check a workflow in your browser](https://ai-grandfather.github.io/n8n-checkup/)** (nothing is uploaded)

[![CI](https://github.com/AI-GrandFather/n8n-checkup/actions/workflows/ci.yml/badge.svg)](https://github.com/AI-GrandFather/n8n-checkup/actions/workflows/ci.yml) [![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

![A result: four things to fix first, each with the reason and the fix](docs/screenshot.png)

## Use it

**In the browser:** in n8n, open the workflow, choose the three dots and **Download**, and drop the file on [the page](https://ai-grandfather.github.io/n8n-checkup/). You can save the result as a PDF for a client.

**On your computer**, for one file or a whole folder (Node.js 20 or newer):

```bash
npx github:AI-GrandFather/n8n-checkup my-workflows/
```

**In CI**, to stop a workflow with serious problems:

```bash
npx github:AI-GrandFather/n8n-checkup workflows/ --strict
```

`--ignore no-retry,time-zone` leaves rules out, and `--json` gives you the results as data.

## What it finds

| | Rule | What it means |
|---|---|---|
| **Fix first** | `no-alert` | It runs by itself, and nobody is told when it fails |
| | `secret` | A password or key is written inside the workflow |
| | `missing-step` | An expression asks for a step that was renamed or deleted |
| | `broken-line` | A line leads to a step that is gone |
| | `placeholder` | `YOUR_API_KEY` and similar text was never filled in |
| | `slack-no-channel` | A Slack step has no channel or person chosen, so n8n won't switch the workflow on |
| | `sql` | Text from outside goes straight into a database command |
| | `one-round-loop` | Nothing leads back to the loop, so only the first batch is handled |
| **Should fix** | `open-webhook` | Anyone with the web address can start it |
| | `hidden-failure` | A step carries on after an error without telling you |
| | `loose-error-output` | The error output isn't connected, so failed items disappear |
| | `sent-twice` | A step that sends messages tries again after an error |
| | `no-answer` | The webhook waits for a "Respond to Webhook" step that never comes |
| | `saved-test-data` | Pinned test data, maybe from a real customer, is in the file |
| | `not-encrypted` | Data goes to an `http://` address |
| | `no-start` | Nothing starts the workflow |
| **Good to know** | `never-runs`, `no-retry`, `time-zone`, `switched-off`, `settings-unknown` | Loose ends worth a look |

The report says where a secret is, but never shows the secret itself.

## Tested on 361 real workflows

I ran it on [a popular public collection](https://github.com/enescingoz/awesome-n8n-templates) and checked a sample of the findings by hand to remove false alarms. In that collection:

- 70 of the 76 workflows that start from a webhook have no password on it
- 38 still have text like `YOUR_API_KEY` in a step (fair for a template, bad in a live workflow)
- 28 have steps that hide their own failures
- 4 ask for a step that doesn't exist

I also ran the Slack rule on 193 Slack workflows from n8n's own template library: 15 have a Slack step with no channel. I confirmed in n8n 3.7.6 that it refuses to switch such a workflow on.

## What it can't see

It reads the workflow and doesn't run it. It can't tell whether your logic is right, whether a login has expired, or what another service sends back. Some findings may be on purpose, so you decide. If it's wrong about something, [send me the rule and the step](https://github.com/AI-GrandFather/n8n-checkup/issues/new), without real keys or customer data.

## Want it fixed for you?

I repair and look after n8n workflows for agencies, for a fixed price: [atharbuilds.com/level4-ops](https://atharbuilds.com/level4-ops/) or [athar@atharbuilds.com](mailto:athar@atharbuilds.com).

## License

[MIT](LICENSE). Not affiliated with n8n.
