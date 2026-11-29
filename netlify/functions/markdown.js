exports.handler = async (event) => {
  const headers = {
    "Content-Type": "application/json"
  };

  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: "POST required" })
    };
  }

  const apiKey = process.env.FIRECRAWL_API_KEY;

  if (!apiKey) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: "FIRECRAWL_API_KEY is missing from Netlify environment variables" })
    };
  }

  try {
    const { url } = JSON.parse(event.body || "{}");
    const target = new URL(url);

    if (!["http:", "https:"].includes(target.protocol)) {
      throw new Error("Only HTTP and HTTPS URLs are supported");
    }

    const response = await fetch("https://api.firecrawl.dev/v2/scrape", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        url: target.href,
        formats: ["markdown"]
      })
    });

    const result = await response.json();

    if (!response.ok) {
      return {
        statusCode: response.status,
        headers,
        body: JSON.stringify({
          error: result.error || result.message || "Firecrawl request failed"
        })
      };
    }

    const markdown = result.data?.markdown;

    if (!markdown) {
      throw new Error("Firecrawl returned no Markdown");
    }

    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({ markdown })
    };

  } catch (error) {
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: error.message })
    };
  }
};
