// WF-05 | Return Run Result: the summary is the last output, after it was logged.
return [{ json: $('Build Run Result').first().json }];
