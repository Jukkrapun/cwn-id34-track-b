"""Run with python -m unittest in the mock-ai environment."""
import json
import math
import unittest
from unittest.mock import patch

from fastapi import HTTPException

import server


class MockTests(unittest.IsolatedAsyncioTestCase):
    async def stream(self, text, attempt=1):
        body = server.ChatRequest(messages=[{"role": "user", "content": text}])
        with patch("server.asyncio.sleep") as sleep:
            response = await server.completions(body, "Bearer test", attempt)
            chunks = [chunk async for chunk in response.body_iterator]
        self.assertEqual(chunks.pop(), "data: [DONE]\n\n")
        events = [json.loads(chunk.removeprefix("data: ")) for chunk in chunks]
        usage = events.pop()["usage"]
        self.assertEqual(events.pop()["choices"][0]["finish_reason"], "stop")
        self.assertEqual(events.pop(0)["choices"][0]["delta"]["role"], "assistant")
        choices = [event["choices"][0] for event in events]
        tokens = [choice["logprobs"]["content"][0] for choice in choices]
        fragments = [choice["delta"]["content"] for choice in choices]
        self.assertEqual(fragments, [t["token"] for t in tokens])
        self.assertEqual(usage["completion_tokens"], len(fragments))
        self.assertEqual(usage["total_tokens"], usage["prompt_tokens"] + len(fragments))
        self.assertEqual([call.args[0] for call in sleep.await_args_list],
                         [server.DELAY_SECONDS] + [0.1] * len(fragments[5:-1]))
        return json.loads("".join(fragments)), fragments, tokens

    async def test_confidence_and_partial_chunk(self):
        for conf in range(101):
            data, parts, tokens = await self.stream(f"[[REFUND:{conf}:21]] refund")
            self.assertEqual(data, {"category": "REFUND", "intent": "check_refund_policy",
                                    "reply": "x" * 21})
            self.assertEqual(parts[5:-1], ["x" * 10, "x" * 10, "x"])
            self.assertEqual(tokens[1]["token"], "REFUND")
            self.assertEqual(math.floor(math.exp(tokens[1]["logprob"]) * 100), conf)
            self.assertTrue(all(t["logprob"] == 0 for t in tokens if t != tokens[1]))

    async def test_default_and_unknown(self):
        data, _, tokens = await self.stream("where is it")
        self.assertEqual(data, {"category": "ORDER", "intent": "cancel_order", "reply": "x" * 120})
        self.assertEqual(math.floor(math.exp(tokens[1]["logprob"]) * 100), 90)
        data, _, _ = await self.stream("[[BILLING:10:0]] question")
        self.assertEqual(data, {"category": "BILLING", "intent": "unknown", "reply": ""})

    async def test_attempts(self):
        for text, attempt in [("poison", 1), ("poison", 3), ("fail2", 1), ("fail2", 2)]:
            with self.assertRaises(HTTPException) as error:
                await self.stream(text, attempt)
            self.assertEqual(error.exception.status_code, 500)
        await self.stream("fail2", 3)
