// TEST | WF-04: A gets a plan and content; B stays without content.
return ['A', 'B'].map((k) => ({ json: { campaign_name: `Automated creative test ${k}` } }));
