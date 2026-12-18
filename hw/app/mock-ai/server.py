"""Stateless OpenAI streaming fixture for the two SupportTriage replicas."""
import asyncio
import json
import math
import os
import re
import secrets
import time
from uuid import uuid4

import uvicorn
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

app = FastAPI()
DELAY_SECONDS = int(os.getenv("MOCK_DELAY_MS", "200")) / 1000
API_KEY = os.getenv("AI_API_KEY")
PREFIX = re.compile(r"^\[\[([A-Z_]+):(\d{1,3}):(\d{1,4})\]\] ")
INTENTS = {
    "ACCOUNT": "create_account",
    "ORDER": "cancel_order",
    "REFUND": "check_refund_policy",
    "CONTACT": "contact_customer_service",
    "INVOICE": "check_invoice",
    "PAYMENT": "check_payment_methods",
    "FEEDBACK": "complaint",
    "DELIVERY": "delivery_options",
    "SHIPPING": "change_shipping_address",
    "SUBSCRIPTION": "newsletter_subscription",
    "CANCEL": "check_cancellation_fee",
}


class Message(BaseModel):
    content: str


class ChatRequest(BaseModel):
    model: str = "triage"
    messages: list[Message] = Field(min_length=1)


async def stream(body: ChatRequest, category: str, conf: int, reply_len: int):
    metadata = {
        "id": f"chatcmpl-{uuid4().hex}",
        "object": "chat.completion.chunk",
        "created": int(time.time()),
        "model": body.model,
    }

    def event(choices, **extra):
        payload = {**metadata, "choices": choices, **extra}
        return "data: " + json.dumps(payload, separators=(",", ":")) + "\n\n"

    completion_tokens = 0

    def fragment(text: str, logprob: float = 0.0):
        nonlocal completion_tokens
        completion_tokens += 1
        token = {"token": text, "logprob": logprob, "bytes": list(text.encode())}
        return event([{
            "index": 0,
            "delta": {"content": text},
            "logprobs": {"content": [{**token, "top_logprobs": [token]}]},
            "finish_reason": None,
        }])

    await asyncio.sleep(DELAY_SECONDS)
    yield event([{"index": 0, "delta": {"role": "assistant", "content": ""},
                  "logprobs": None, "finish_reason": None}])
    yield fragment('{"category": "')
    # Aim at the midpoint of each percentage bin to avoid rounding down by one.
    yield fragment(category, math.log((conf + 0.5) / 100) if conf < 100 else 0.0)
    yield fragment('", "intent": "')
    yield fragment(INTENTS.get(category, "unknown"))
    yield fragment('", "reply": "')
    for offset in range(0, reply_len, 10):
        await asyncio.sleep(0.1)
        yield fragment("x" * min(10, reply_len - offset))
    yield fragment('"}')
    yield event([{"index": 0, "delta": {}, "finish_reason": "stop"}])
    # Mock prompt accounting uses whitespace-delimited words, without a tokenizer.
    prompt_tokens = sum(len(message.content.split()) for message in body.messages)
    yield event([], usage={
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": prompt_tokens + completion_tokens,
    })
    yield "data: [DONE]\n\n"


@app.get("/health")
async def health():
    return {"status": "ok"}


@app.post("/v1/chat/completions")
async def completions(body: ChatRequest, authorization: str = Header(""),
                      x_attempt: int = Header(1)):
    # Compose validates the key at NGINX. Standalone replicas can also pin it.
    scheme, _, token = authorization.partition(" ")
    if (scheme.lower() != "bearer" or not token or any(c.isspace() for c in token)
            or (API_KEY and not secrets.compare_digest(token.encode(), API_KEY.encode()))):
        raise HTTPException(401, "Invalid bearer token", headers={"WWW-Authenticate": "Bearer"})

    text = body.messages[-1].content
    if "poison" in text or ("fail2" in text and x_attempt <= 2):
        raise HTTPException(500, "Simulated upstream failure")

    category, conf, reply_len = "ORDER", 90, 120
    if match := PREFIX.match(text):
        category, conf, reply_len = match[1], min(100, int(match[2])), int(match[3])
    return StreamingResponse(stream(body, category, conf, reply_len),
                             media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8001")))
