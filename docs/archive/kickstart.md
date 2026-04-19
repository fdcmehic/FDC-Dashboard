# KICKSTART.md — Phase 1: Project Definition & Discovery

> **Purpose:** Fill this document out at the very start of any new project. It captures the raw idea, sharpens it through structured brainstorming, and produces a clear enough brief to feed into Phase 2 (build.md generation). Be honest, be messy, refine later.
>
> **Recommended workflow:** Don't fill this out alone. Open a conversation with Sonnet and iterate together. Paste your partial answers, let it challenge your assumptions, suggest alternatives, and pressure-test your scope. Two to three rounds is the sweet spot — enough to sharpen, not so much that you're stalling. You are the decision-maker; the LLM is a sparring partner.
>
> **Scaling this document:** For small projects (a weekend hack, a CLI tool, a script), fill in only §1, §3.2, §3.3, §8, and §10. Skip the rest. The thinking matters more than the paperwork. For large projects, fill in everything.
>
> **Adopting mid-project?** This template is for new projects. If you're bringing an existing project under this framework, use `adopt.md` instead — it's built for documenting what already exists rather than what you're imagining.

---

## 1. THE SPARK

### 1.1 One-Liner
_Describe the project in a single sentence. If you can't, you don't understand it yet._

> 

### 1.2 The Problem
_What pain point, gap, or opportunity does this address? Why does it matter?_

> 

### 1.3 The "So What?" Test
_If this project succeeds perfectly, what changes in the world? Who cares?_

> 

---

## 2. BRAINSTORM DUMP

_Stream of consciousness. No filtering. Write every idea, feature, wild tangent, "what if", and half-baked thought. You will prune later._

- 
- 
- 

### 2.1 What Excites You Most?
_Circle back through the dump above. Which 2-3 ideas give you energy?_

1. 
2. 
3. 

### 2.2 What Scares You Most?
_Which parts feel hardest, riskiest, or most uncertain? These are your real challenges._

1. 
2. 
3. 

---

## 3. TARGET & SCOPE

### 3.1 Who Is This For?
_Be specific. "Everyone" is not an audience._

| Attribute | Description |
|-----------|-------------|
| Primary user | |
| Secondary user | |
| Anti-user (who is this NOT for?) | |
| User's technical level | |
| User's context (when/where do they use this?) | |

### 3.2 Core Use Cases
_List the 3-5 things a user MUST be able to do. Everything else is a "nice to have"._

1. 
2. 
3. 
4. 
5. 

### 3.3 Explicit Non-Goals
_What are you deliberately NOT building? Writing this down prevents scope creep._

- 
- 
- 

---

## 4. PRIOR ART & LANDSCAPE

### 4.1 Existing Solutions
_What already exists? What do they get right? What do they get wrong?_

| Solution | Strengths | Weaknesses | Your Differentiation |
|----------|-----------|------------|---------------------|
| | | | |
| | | | |
| | | | |

### 4.2 Inspiration (Outside Your Domain)
_Anything from other fields, products, experiences, or art that shapes your vision._

- 
- 

---

## 5. GOALS & SUCCESS CRITERIA

### 5.1 Project Goals
_Concrete, measurable where possible._

| Goal | Metric / Definition of Done | Priority (must / should / could) |
|------|----------------------------|----------------------------------|
| | | |
| | | |
| | | |

### 5.2 Personal / Learning Goals
_What do YOU want to get out of building this?_

- 
- 

### 5.3 Timeline & Milestones
_Rough targets. Will be refined in build.md._

| Milestone | Target Date | Notes |
|-----------|-------------|-------|
| Proof of concept | | |
| MVP / first usable version | | |
| Beta / soft launch | | |
| v1.0 / public release | | |

---

## 6. CONSTRAINTS & REALITIES

### 6.1 Hard Constraints
_Non-negotiable boundaries._

- **Budget:** 
- **Time:** 
- **Team size:** 
- **Platform/device requirements:** 
- **Regulatory / legal:** 
- **Must integrate with:** 

### 6.2 Technical Preferences & Leanings
_You don't need final decisions here — just tendencies and strong opinions._

- **Language / framework leanings:** 
- **Hosting / infrastructure ideas:** 
- **Preferred tools or services:** 
- **Things you refuse to use:** 

### 6.3 Known Risks
_What could kill this project?_

| Risk | Likelihood | Impact | Mitigation Idea |
|------|-----------|--------|-----------------|
| | | | |
| | | | |

---

## 7. ROUGH SHAPE

### 7.1 System Sketch
_Describe the high-level shape in words. What are the major pieces? How do they connect? Draw it on paper if that helps, then describe it here._

> 

### 7.2 Data — What Flows Through This?
_What are the core "nouns" (entities, objects, documents) and how do they relate?_

- 
- 
- 

### 7.3 Key Technical Questions
_Things you need to figure out before or during the build._

1. 
2. 
3. 

---

## 8. MVP DEFINITION

### 8.1 The Smallest Thing That Works
_If you had to ship something useful in one week, what would it be? Strip everything else away._

> 

### 8.2 MVP Feature Set (Ordered)
_List features in strict priority order. Draw a line where "MVP" ends._

1. 
2. 
3. 
------- MVP line -------
4. 
5. 
6. 

---

## 9. OPEN QUESTIONS

_Everything you don't know yet. These feed directly into research tasks in build.md._

- [ ] 
- [ ] 
- [ ] 

---

## 10. SPIKES & PROTOTYPES

_If any of your open questions (§9) or scary parts (§2.2) involve real technical uncertainty — "can this even work?" — answer them with a throwaway prototype BEFORE generating build.md. Don't build a detailed plan on unverified assumptions._

### Spike Log

| Question to Answer | Approach | Result | Decision |
|-------------------|----------|--------|----------|
| _e.g. "Can we get < 200ms latency from this API?"_ | _Built a minimal test script, measured 50 calls_ | _Avg 340ms, p95 580ms_ | _Need caching layer or different provider_ |
| | | | |
| | | | |

_If no spikes are needed, write "No technical unknowns require prototyping" and move on._

---

## 11. DECISION LOG

_Running record of decisions made during the kickstart brainstorming phase. One line each. This context is gold for Opus when it generates build.md._

| Date | Decision | Reasoning | Decided With |
|------|----------|-----------|-------------|
| _e.g. 2026-04-18_ | _React over Svelte_ | _Team familiarity, ecosystem maturity, hiring pool_ | _Sonnet brainstorm_ |
| | | | |
| | | | |

---

## 12. PROJECT METADATA

| Field | Value |
|-------|-------|
| Project codename | |
| Created | YYYY-MM-DD |
| Author(s) | |
| Repository | |
| Related documents | |
| Status | Draft / In Review / Approved |

---

> **Next step:** Feed this completed document to Phase 2 to generate `build.md`.  
> **Recommended prompt:**  
> _"Here is my project kickstart document. Generate a detailed build.md blueprint following the build.md template. Be thorough on architecture, phased implementation plan, testing strategy, and deployment pipeline. Pay close attention to my decision log and spike results — incorporate those findings into your architectural decisions. Flag any gaps, contradictions, or unresolved risks you find in my kickstart."_
