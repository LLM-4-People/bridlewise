---
layout: default
title: "Review a code change in Bridlewise"
description: "Try the guided demo. Step through a recorded coding task, inspect the edit and its checks, and see which tool request the policy refused."
permalink: /
page_class: home
---

<section class="hero hero-demo">
  <div class="hero-intro">
    <p class="eyebrow">Interactive demo <span class="dot" aria-hidden="true"></span> Recorded run</p>
    <h1>Spot the <em>bug</em></h1>
    <p class="lede">Which item does this function return? Start the example to inspect the fix and see why Bridlewise blocked a second edit.</p>
  </div>

  <div class="hero-workspace">
    <iframe class="hero-demo-frame" title="Try the guided Bridlewise example" src="{{ site.data.guided_demo.path | relative_url }}?view=embedded" height="544" data-demo-presentation="bridlewise-presentation-v1" loading="eager"></iframe>
    <noscript><p>Enable JavaScript to step through the example, or <a href="{{ '/quickstart/' | relative_url }}">read the Quickstart</a>.</p></noscript>
  </div>
  <nav class="hero-links" aria-label="Demo and local setup">
    <a href="{{ site.data.guided_demo.path | relative_url }}">Open the full-page demo</a>
    <a href="{{ '/quickstart/' | relative_url }}#setup-options">Set up your own task locally</a>
  </nav>
</section>

<section class="section section-wide">
  <div class="section-head">
    <h2>What can an agent do?</h2>
    <p class="section-lede">Bridlewise records which tools an agent asks to use, what the project allows and which files change. Try these simulations in your browser. Neither one touches your files.</p>
  </div>
  <div class="screenshot-grid">
    <figure class="screenshot">
      <a href="{{ '/policy-lab/' | relative_url }}">
        <img loading="lazy" src="{{ '/assets/policy-lab-preview.png' | relative_url }}" alt="Policy controls beside the decision for a sample request">
        <span>Try a policy decision</span>
      </a>
      <figcaption>Change a permission and repeat the same request. Compare the two decisions to see which rule applies.</figcaption>
    </figure>
    <figure class="screenshot">
      <a href="{{ '/run/' | relative_url }}">
        <img loading="lazy" src="{{ '/assets/run-record-preview.png' | relative_url }}" alt="Timeline with a test for unauthenticated requests open in the inspector">
        <span>Explore the original run timeline</span>
      </a>
      <figcaption>Select an event to find the tool call that triggered it. Follow the edit to the test for unauthenticated requests.</figcaption>
    </figure>
  </div>
</section>

<section class="section">
  <div class="section-head">
    <h2>Follow a change on GitHub</h2>
  </div>
  <div class="prose">
    <p>Open a <a href="{{ site.repository_url }}/pulls?q=is%3Apr+is%3Amerged">merged pull request</a>. Compare the patch in <strong>Files changed</strong> with the jobs in <strong>Checks</strong>. Which behavior did those jobs test?</p>
    <p>The <a href="{{ '/github/' | relative_url }}">GitHub guide</a> connects checks to issues, decisions and releases. The <a href="{{ '/evidence/' | relative_url }}">evidence guide</a> explains what each result proves.</p>
  </div>
</section>

<section class="section section-wide">
  <div class="section-head">
    <h2>Inside the cockpit</h2>
    <p class="section-lede">These screenshots show a local run, its measurements, and the settings available to the person running it.</p>
  </div>

  <div class="screenshot-grid">
    <figure class="screenshot">
      <img loading="lazy" src="{{ '/assets/cockpit-flow.png' | relative_url }}" alt="Chat shows a completed file read and a reply explaining how the server checks a request">
      <figcaption><strong>Flow.</strong> Read the conversation alongside its tool calls.</figcaption>
    </figure>
    <figure class="screenshot">
      <img loading="lazy" src="{{ '/assets/cockpit-switch.png' | relative_url }}" alt="The switch shows projects and recent conversations with measured outcomes">
      <figcaption><strong>Switch.</strong> Reopen a project or a recent conversation.</figcaption>
    </figure>
    <figure class="screenshot">
      <img loading="lazy" src="{{ '/assets/cockpit-instruments.png' | relative_url }}" alt="Instruments shows measured signals, with controls to pin a reading or ask about it">
      <figcaption><strong>Instruments.</strong> Pin a reading or ask what it measures.</figcaption>
    </figure>
    <figure class="screenshot">
      <img loading="lazy" src="{{ '/assets/cockpit-settings.png' | relative_url }}" alt="The settings room indexes settings with their current values">
      <figcaption><strong>Settings.</strong> Find a setting and inspect its current value.</figcaption>
    </figure>
  </div>
</section>

<section class="section">
  <div class="section-head">
    <h2>Run your first local task</h2>
    <p class="section-lede">To send your own prompt, install Bridlewise with Node 24, start the local server and connect a model provider. Use a disposable project and a key you can revoke.</p>
  </div>
  <div class="callout warning">
    <p><strong>Developer preview. Keep sensitive, proprietary, regulated and production code out of the harness.</strong> The preview has not had a security audit. Expect breaking changes and possible data loss. Make a backup before you start.</p>
    <p><a href="{{ '/security/' | relative_url }}">Review the limits</a> · <a href="{{ '/known-issues/' | relative_url }}">Check known issues</a></p>
  </div>
  <div class="actions">
    <a class="button primary" href="{{ '/quickstart/' | relative_url }}">Install locally</a>
    <a class="button" href="{{ '/codespaces/' | relative_url }}">Prepare a GitHub workspace</a>
    <a class="button" href="{{ site.testing_url }}">Contribute on GitHub</a>
  </div>
</section>
