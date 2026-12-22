import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import siteConfig from '@/website.config.json';

export const config = {
  // Leave room for the relevance check plus a streamed answer.
  maxDuration: 60,
};

export default async function handler(req, res) {
  if (siteConfig.enableChatbot === false) {
    return res.status(403).json({ error: 'Chatbot is disabled' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { messages } = req.body;
    const name = siteConfig.name || "";

    if (!Array.isArray(messages)) {
      return res.status(400).json({ error: 'Invalid messages format' });
    }

    // Guard to ensure the query is related to the portfolio, skills, or experience
    const lastUserMessage = messages
      .filter(m => m.role === 'user')
      .slice(-1)[0]?.content || '';

    const apiKey = process.env.NVIDIA_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'NVIDIA API key not configured' });
    }

    const query = lastUserMessage.toLowerCase();
    const words = query.trim().split(/\s+/);
    const isGreetingOrShort = words.length <= 2;

    let verdict = 'YES';
    try {
      // Clone the messages array and insert classification instructions
      const classificationMessages = [...messages];
      if (classificationMessages[0] && classificationMessages[0].role === 'system') {
        const originalSystemContent = classificationMessages[0].content;
        const contextIndex = originalSystemContent.indexOf('Context:');
        const contextSection = contextIndex !== -1 ? originalSystemContent.slice(contextIndex) : '';

        classificationMessages[0] = {
          role: 'system',
          content: `You are a relevance classifier. Analyze the context and the conversation history below. Determine if the user's latest query is related to ${name}'s background, research, publications, projects, education, career, skills, contact info, or standard chatbot greetings.\n\nOutput your response in the following format:\nThought: [one brief sentence explaining if it is related or unrelated]\nVerdict: [YES or NO]\n\n${contextSection}`
        };
      }

      // Use a fast classification call to determine relevance
      const classificationResponse = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'meta/llama-3.1-8b-instruct',
          messages: classificationMessages,
          max_tokens: 40,
          temperature: 0.1,
        }),
      });

      if (classificationResponse.ok) {
        const data = await classificationResponse.json();
        verdict = data.choices?.[0]?.message?.content || 'YES';
      }
    } catch (classifyErr) {
      console.warn('Classifier fallback triggered:', classifyErr);
      
      const nameParts = name.toLowerCase().split(/\s+/);
      const keywords = [
        ...nameParts, 'phd', 'master', 'advisor', 
        'research', 'paper', 'publication', 'project', 'experience', 'work', 
        'job', 'intern', 'skill', 'resume', 'cv', 'email', 'contact', 'git', 
        'linkedin', 'portfolio', 'website', 'thesis', 'agent', 
        'academic', 'student', 'gpa', 'course', 'class', 'teach', 'award',
        'hi', 'hello', 'hey', 'yo', 'greetings', 'help', 'introduce', 'about',
        'who is', 'who are', 'who was', 'what is', 'what are', 'where did', 'tell me'
      ];
      const hasKeyword = keywords.some(keyword => {
        const escaped = keyword.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
        const regex = new RegExp(`\\b${escaped}\\b`, 'i');
        return regex.test(query);
      });
      if (!isGreetingOrShort && !hasKeyword) {
        verdict = 'NO';
      }
    }

    if (verdict.toUpperCase().includes('VERDICT: NO')) {
      return res.status(400).json({
        error: `I can only answer questions related to ${name}'s portfolio, research, experience, or skills. Please ask a relevant question!`,
      });
    }

    const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'meta/llama-3.1-8b-instruct',
        messages: messages,
        stream: true,
        temperature: 0.5,
        max_tokens: 1024,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return res.status(response.status).json({ error: `NVIDIA API error: ${errorText}` });
    }

    // Stream the upstream body to the client as it arrives
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
    });
    await pipeline(Readable.fromWeb(response.body), res);
  } catch (error) {
    // Mid-stream failure or client disconnect: too late to send a JSON error
    if (res.headersSent) {
      res.end();
      return;
    }
    return res.status(500).json({ error: error.message });
  }
}
