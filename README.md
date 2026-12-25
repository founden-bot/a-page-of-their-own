# A Page of Their Own

**Every lead AWS sends a partner gets a page made for that one customer. The customer uses it to work out their own case. What they do there becomes the co-sell opportunity, written by Partner Central's own agent, with who said what behind every field.**

Open **https://a-page-of-their-own.founden-sites.workers.dev** and be both sides: the partner at the desk, and the customer on the phone inside it. Or [watch it in under three minutes](https://www.youtube.com/watch?v=dq9CCw1z3_c) first.

The practice desk has three made-up leads in the Partner Central **Sandbox**. Every visitor gets a desk of their own, so try anything.

## The problem

AWS shares a lead: somebody stopped at a booth or stayed after a webinar, and said one sentence. "Freezer doors left open cost us two loads of shrimp this year and nobody was told until morning."

Two things happen to it now. The customer gets "Hi Dana, thanks for your interest, do you have fifteen minutes?", which says nothing about shrimp and asks for something. And the partner cannot send it back to AWS as an opportunity, because AWS's sellers need what the lead does not say: what it costs, why now, who signs, what they use today, how they want to buy. So it waits for a call that often does not come, or somebody fills in the fields with a guess.

| | Before | With a page of their own |
|---|---|---|
| What the customer gets first | an email that asks for a call | a page about their own problem, and at the end a one-page case for whoever has to agree |
| Who answers the qualification questions | a salesperson, in a call, if there is one | the customer, because each answer completes their own case |
| Who else gets to see it | nobody, until a second meeting | whoever has to agree: the case has a link of its own |
| What reaches Partner Central | what the salesperson remembers or guesses | what the customer did, with its source on every field |
| Time from lead to a page the customer can open | the time it takes to write one, so usually never | about a minute |

In our test runs the page took 50 to 80 seconds from the lead, and the opportunity another minute of waiting plus one yes. Whether customers fill it in more often than they answer an email we have not measured yet: that needs a partner's real leads.

## Who does what

![From a lead to a co-sell opportunity](docs/process.png)

1. **Partner Central's agent writes the sales play.** Through the [Partner Central agents MCP server](https://docs.aws.amazon.com/partner-central/latest/APIReference/mcp-getting-started.html) it says what this customer likely needs, and the five things to find out before AWS can co-sell.
2. **A language model turns the play into a page.** Not a form with the five questions on it: every question becomes something the customer wants to do. "What does it cost you?" becomes a sentence in their own words with two blanks, which adds itself up. "Why now?" becomes the day it has to work, which counts back to the day the work must start.
3. **The customer does what they like.** Everything they fill in shows up in a one-page case beside it, which they can print or send to whoever has to agree. That person can say "I would go ahead with this" or ask something. The desk sees each of these as a numbered fact, as it happens.
4. **Partner Central's agent writes the opportunity** from the numbered facts: L is AWS's lead, C is what the customer did, P is the partner's own price list. Before it saves anything it stops and asks.
5. **Plain code traces every field** of that request back to the facts ([`src/evidence.ts`](src/evidence.ts)) and puts it before the partner. A number, a name, a date or a claim that stands in no fact is marked "Nobody said this", with a button that takes it out.
6. **The partner says yes**, once to what is written and once to sending it to AWS.

## Why the tracing is code

While building this we gave the agent the numbered facts and told it to use nothing else. It wrote them up well. It also wrote that we had "initialized discussions with customer" about a hotel group nobody had talked to yet, and that a cold store has "no real-time alert", which its head of operations never said. Small things, and that is the trouble: a person who sees "Is this right?" above twelve plausible fields says yes. In [an earlier project](https://github.com/founden-bot/ring-me-after) the same agent moved a deal's close date to a day the customer had named for something else, and its summary did not mention it.

So these are rules in code, not requests to a model:

- **On the customer's page**, every number has to stand in the lead or in the partner's price list, and the headline has to be the customer's own words, letter for letter. A page that breaks a rule goes back to the model with the reason ([`src/page.ts`](src/page.ts)). The page never says what a problem costs: that number is the customer's to fill in, and the sums are done by code ([`src/offer.ts`](src/offer.ts)).
- **In the opportunity**, every field shows the facts it rests on. What nobody said comes first, marked, and never slips by.
- **The customer's questions are answered from the partner's facts only.** A question they do not answer is passed on to a person, and the page says so.
- **Saved means saved.** After the yes the opportunity is read back from Partner Central and compared field by field. This is how we learned that AWS keeps one contact for each opportunity, and drops a whole update when a solution is described in 256 characters. A field that is too long now goes back to the agent before anybody has to look at it. For the rest the desk names what AWS did not keep, and the agent finishes it.

## How it is built

![How it is built](docs/architecture.png)

- **The lead is a real one**: a `Lead` engagement in Partner Central. AWS looks the company up (`StartProspectingFromEngagementTask`), what the customer does is added to the lead (`UpdateEngagementContext`), and AWS turns the lead into the opportunity (`StartOpportunityFromEngagementTask`), so the two stay connected.
- **One Durable Object per desk** on Cloudflare holds the leads, the answers, and everyone who has the desk open. What the customer types on their phone is on the partner's screen in the same second.
- **AWS IAM** limits the desk to one catalog. In [`infra/partner-central.yaml`](infra/partner-central.yaml) the catalog is a condition on every permission, so a desk set up for the Sandbox cannot touch a real lead, whatever it is told.
- **Amazon EventBridge** brings Partner Central's own events to the desk: that is how a new lead gets there, and how the desk knows that AWS answered.
- **No tracking.** The customer's page has no analytics, no cookies and no third-party script. It says who reads what they fill in, and one press forgets all of it. The link is long and random, and closed to search engines.

## What was tested

| | |
|---|---|
| The tracing, on requests Partner Central's agent really made, and on the same requests with things put in that nobody said; numbers, dates, sums | `npm test` |
| The whole way against the real agent in the Sandbox, without a browser: lead, play, page, answers, opportunity, trace, yes, read back | `npm run evals` |

## Run your own

You need an AWS account linked to Partner Central (the Sandbox catalog is enough to start), a Cloudflare account, and a key for a language model.

```bash
npm install
npx wrangler deploy                      # tells you your address
npx wrangler secret put SALT             # any long random text
npx wrangler secret put HOOK_TOKEN       # any long random text
npx wrangler secret put ANTHROPIC_API_KEY

aws cloudformation deploy --region us-east-1 --stack-name a-page-of-their-own \
  --template-file infra/partner-central.yaml --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides Catalog=Sandbox HookUrl=https://<your address>/hooks/aws HookToken=<the same HOOK_TOKEN>
aws iam create-access-key --user-name a-page-of-their-own-Sandbox
npx wrangler secret put AWS_ACCESS_KEY_ID
npx wrangler secret put AWS_SECRET_ACCESS_KEY
```

**Make it yours.** [`partner.json`](partner.json) is all there is to fill in: who you are, the facts your page may use, your prices, the weeks the work takes, and your pictures.

**Your real leads.** Set `CATALOG` to `AWS` and `PRACTICE` to `no`, add a `DESK_KEY` secret, and deploy the stack with `Catalog=AWS`. The desk then opens with the leads AWS shared with you, and AWS's answers are AWS's. Any endpoint that speaks OpenAI's chat format works in place of Anthropic: `OPENAI_COMPATIBLE_URL`, `OPENAI_COMPATIBLE_KEY` and `OPENAI_COMPATIBLE_MODEL`.

## What it does not do

- On the practice desk the partner, the customers and the prices are made up, and **AWS's side is played**: the Sandbox has no reviewers, so 20 seconds after you send an opportunity the desk itself sets the review to "Approved", the way AWS documents for testing. Everything else (the lead, the agent, its approval requests, the submission checks, the events) is AWS's own.
- It does not send the email that takes the link to the customer. It writes it, and you send it.
- A page is written once. If the customer's problem turns out to be another one, that is for the call.
- The tracing knows whether something was said, not whether it is true. If a customer says their losses are twice what they are, so will the opportunity.
- The practice desk writes 40 pages a day. After that it shows ones written earlier, and says so. A desk is gone after two weeks.

---

Built by [Founden](https://founden.ai), the AI that builds and runs online companies, with Claude Code. MIT licensed. Not affiliated with AWS.
