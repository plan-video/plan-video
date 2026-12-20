Sometimes a network turns a post down, or can't be reached. Here's what plan.video does, and what you can do.

## What plan.video does

- **It tries again.** If a send might work later, like when a network is busy, plan.video tries again after 2, 10 and 30 minutes.
- **It doesn't post twice.** If plan.video can't tell whether a post went out, it marks it failed instead of risking a second copy, and asks you to check the network.
- **It skips posts that are too late.** A post more than 24 hours past its time isn't sent.

## Find failed posts

Open the **Calendar**, switch to **List** and choose **Failed**, which shows while any post has failed. Each post says why it failed and what to do, like *Connect X in Connections, then post it.*

Failed posts also show in **Inbox**, and you get an email, unless it was a **Post now** that failed in front of you on its first try. The same email lists any [VOD Studio](/docs/vod-studio) part that couldn't be cut. To stop these emails, turn off **Post problems** in **Settings → Emails**.

## Send it again

Fix what the message says, then click **Retry**. When the network might already have the upload, the button says **Check again** instead, so the post isn't sent twice.

## Common reasons

<AccordionGroup>
  <Accordion title="The account needs to be reconnected">
    The network ended plan.video's login. Sign in to the account again in **Settings** → **Connections**, then retry. See [Connect accounts](/docs/connect-accounts#reconnect-an-account).
  </Accordion>
  <Accordion title="The video doesn't fit the network">
    Check its length, size and shape against [the network's limits](/docs/networks).
  </Accordion>
  <Accordion title="The caption is too long">
    Shorten the caption for that network, then retry.
  </Accordion>
  <Accordion title="X's limit was reached">
    Each plan posts to X up to a set number of times in any 30 days, and fewer of those with a link. A post past that isn't sent, and its error says when there's room again. See [X](/docs/x). Past 50 posts in a day, a post isn't a failure: it waits and goes out on its own.
  </Accordion>
  <Accordion title="The Free plan's 10 posts a month were used">
    The Free plan sends 10 posts a month across all your accounts, and **New post** stops you there. A post that gets past that anyway, such as one scheduled before a **Post now**, isn't sent. Click **Upgrade** for unlimited posts, then **Retry**. Or wait until the oldest post is 30 days old, when it frees up a place.
  </Accordion>
</AccordionGroup>
