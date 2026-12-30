// TEST | WF-03: WF-02 plans campaigns A, B and C. D stays without a calendar.
const made = $input.all().map((i) => i.json);
if (made.length !== 4 || made.some((c) => !c.campaign_id)) throw new Error(`test setup failed in WF-01: ${JSON.stringify(made).slice(0, 300)}`);
return made.slice(0, 3).map((c) => ({ json: { campaign_id: c.campaign_id } }));
