import axios from "axios";
import * as cheerio from "cheerio";

async function getArticleUrl(googleRssUrl) {
    // 1. Fetch the redirect page to get the required payload parameters
    const response = await axios.get(googleRssUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36"
      }
    });
    const $ = cheerio.load(response.data);
    
    // Extract the 'data-p' attribute which contains the necessary state
    const data = $('c-wiz[data-p]').attr('data-p');
    if (!data) {
      throw new Error("Could not find data-p attribute");
    }
    const obj = JSON.parse(data.replace('%.@.', '["garturlreq",'));

    // 2. Prepare the payload for the batchexecute protocol
    const payload = new URLSearchParams();
    payload.append("f.req", JSON.stringify([[
        ['Fbv4je', JSON.stringify([...obj.slice(0, -6), ...obj.slice(-2)]), 'null', 'generic']
    ]]));

    const headers = {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36'
    };

    // 3. Request the actual URL from Google's API
    const postResponse = await axios.post(
        'https://news.google.com/_/DotsSplashUi/data/batchexecute', 
        payload, 
        { headers }
    );

    // 4. Parse the response to extract the original URL
    const cleanData = postResponse.data.replace(")]}'\n", "");
    const parsedData = JSON.parse(cleanData);
    const arrayString = parsedData[0][2];
    const articleUrl = JSON.parse(arrayString)[1];
    
    return articleUrl;
}

// Usage
const rssUrl = 'https://news.google.com/rss/articles/CBMiqgFBVV95cUxPdmJTRW5Rc29LQ1pEdVI2TW1DdzBHVURPeEo4LWVUUEVhTHQ2aEY5ak9fdmVCdC1HZFN2N1pyTnFYaHgyTU5nVzB2dWdxM1RJVnMtdUFHaUlKa254MEJOWDQ2V1cweGVrbTI3SktpdEZsUWlIMm1zN1pCTHc3aXpEQ1c1bzgzMFdXZmZsYm9CSXBRaGxVS2xUZ3BXdlFLNnNTQVlCUGFtVGxRZw?oc=5';
getArticleUrl(rssUrl).then(url => console.log('Resolved Final URL:', url)).catch(console.error);
