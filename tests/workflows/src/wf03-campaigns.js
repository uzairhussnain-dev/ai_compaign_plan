// TEST | WF-03: A = AI off, B = AI on without a credential, C = mock Gemini, D = no calendar.
return ['A', 'B', 'C', 'D'].map((k) => ({ json: { campaign_name: `Automated content test ${k}` } }));
