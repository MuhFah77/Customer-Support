import { generateText, stepCountIs } from 'ai';
import {
  KNOWLEDGE_BASE_DESCRIPTION,
  ANSWERING_MODEL,
} from './constants.js';
import { getRetrievalWebSearchPrompt } from './prompts.js';
import { openai } from './config.js';
import { knowledgeBaseTool } from './tools/knowledgeBaseTool.js';

const TOOL_CALLING_MODEL =
  process.env.OPENROUTER_MODEL || ANSWERING_MODEL || 'openai/gpt-4o-mini';

const MAX_TOOL_STEPS = 3;

/**
 * Gets an LLM response using tool calling for KB retrieval.
 * For OpenRouter web search, use an :online model in .env.
 */
export async function webSearchRetrievalAgent(question) {
  console.log(`[ToolBased] Received question: ${question}`);

  const tools = {
    knowledgeBaseSearch: knowledgeBaseTool,
  };

  try {
    const result = await generateText({
      model: openai(TOOL_CALLING_MODEL),
      tools,
      stopWhen: stepCountIs(MAX_TOOL_STEPS),
      system: getRetrievalWebSearchPrompt(KNOWLEDGE_BASE_DESCRIPTION),
      prompt: question,
    });

    console.log('[ToolBased] generateText finished.');

    let answer = result.text || '';
    let sources = null;
    let toolUsed = null;

    const kbToolCallStep = result.steps?.find((step) =>
      step.toolCalls?.some((tc) => tc.toolName === 'knowledgeBaseSearch')
    );

    if (kbToolCallStep) {
      console.log('[ToolBased] Knowledge base tool call detected in steps.');
      toolUsed = 'knowledgeBaseSearch';

      const kbToolCall = kbToolCallStep.toolCalls.find(
        (tc) => tc.toolName === 'knowledgeBaseSearch'
      );

      const kbToolResultStep = result.steps?.find((step) =>
        step.toolResults?.some(
          (tr) => tr.toolCallId === kbToolCall.toolCallId
        )
      );

      const kbToolResult = kbToolResultStep?.toolResults?.find(
        (tr) => tr.toolCallId === kbToolCall.toolCallId
      );

      const kbResultData = kbToolResult?.output;

      if (kbResultData?.retrievedDocuments) {
        console.log('[ToolBased] Extracted KB documents from tool result.');

        sources = kbResultData.retrievedDocuments.map((doc) => ({
          type: 'knowledgeBase',
          content: doc.content,
          metadata: doc.metadata,
          similarity: doc.similarity,
        }));
      } else if (kbResultData?.info) {
        console.log("[ToolBased] KB tool returned 'info':", kbResultData.info);
      } else if (kbResultData?.error) {
        console.warn('[ToolBased] KB tool returned an error:', kbResultData.error);
      }
    }

    if (!answer.trim() && toolUsed) {
      answer = `I used the ${
        toolUsed === 'knowledgeBaseSearch' ? 'knowledge base' : 'tool'
      } but did not generate a final summary.`;
    }

    return {
      answer: answer || "I couldn't generate a response.",
      sources,
      toolUsed,
    };
  } catch (error) {
    console.error('[ToolBased] Error in RAG process:', error);

    return {
      answer:
        'I encountered an error while processing your request using tool calling. Please try again later.',
      sources: null,
      toolUsed: null,
    };
  }
}