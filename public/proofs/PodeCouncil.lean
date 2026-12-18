/-
  Pode's council rules, machine-checked in Lean 4 (core only, no extra libraries).

  This file models the rules in pode's server code (api/_gov.js and api/_airdrop.js) and proves
  properties about them. The model is written to match the JavaScript line for line; the JavaScript
  is also tested against the same properties (tools/rulestest.mjs). What is NOT covered here:
  the server, the database, the network, signatures, or the solana programs pode calls.

  What is proven:
    1. no votes, or turnout below quorum, means nothing happens
    2. a winner always has strictly more weight than every other option
    3. a tie at the top means nothing happens
    4. each vote adds exactly the voter's snapshot weight to exactly one option;
       a wallet with no snapshot weight changes nothing
    5. a round's budget is never more than a quarter of pode's wallet (and never more than the wallet)
    6. airdrop claims, in any order and any amounts, never pay out more than the round's budget,
       and no single claim pays more than its computed amount
-/
namespace Pode

/-! ## 1-3. deciding a round -/

inductive Choice where
  | airdrop
  | burn
  | lock
  deriving DecidableEq, Repr

structure Tally where
  airdrop : Nat
  burn : Nat
  lock : Nat
  deriving Repr

def Tally.get (t : Tally) : Choice → Nat
  | .airdrop => t.airdrop
  | .burn => t.burn
  | .lock => t.lock

def Tally.voted (t : Tally) : Nat := t.airdrop + t.burn + t.lock

/-- quorum: `total * quorumBps / 10000` (JS: totalWeightRaw * round(quorumPct * 100) / 10000n) -/
def need (total quorumBps : Nat) : Nat := total * quorumBps / 10000

/-- JS `decide`: no votes or below quorum: nothing. otherwise the heaviest option wins, a tie at the top: nothing. -/
def decide (t : Tally) (total quorumBps : Nat) : Option Choice :=
  if t.voted = 0 ∨ t.voted < need total quorumBps then none
  else if t.burn < t.airdrop ∧ t.lock < t.airdrop then some .airdrop
  else if t.airdrop < t.burn ∧ t.lock < t.burn then some .burn
  else if t.airdrop < t.lock ∧ t.burn < t.lock then some .lock
  else none

theorem no_votes_nothing_happens (t : Tally) (total quorumBps : Nat) (h : t.voted = 0) :
    decide t total quorumBps = none := by
  simp [decide, h]

theorem below_quorum_nothing_happens (t : Tally) (total quorumBps : Nat)
    (h : t.voted < need total quorumBps) : decide t total quorumBps = none := by
  simp [decide, h]

theorem winner_is_strictly_heaviest (t : Tally) (total quorumBps : Nat) (c : Choice)
    (h : decide t total quorumBps = some c) : ∀ c', c' ≠ c → t.get c' < t.get c := by
  intro c' hne
  unfold decide at h
  by_cases h0 : t.voted = 0 ∨ t.voted < need total quorumBps
  · rw [if_pos h0] at h
    cases h
  · rw [if_neg h0] at h
    by_cases h1 : t.burn < t.airdrop ∧ t.lock < t.airdrop
    · rw [if_pos h1] at h
      have hc := Option.some.inj h
      subst hc
      cases c' with
      | airdrop => exact absurd rfl hne
      | burn => exact h1.1
      | lock => exact h1.2
    · rw [if_neg h1] at h
      by_cases h2 : t.airdrop < t.burn ∧ t.lock < t.burn
      · rw [if_pos h2] at h
        have hc := Option.some.inj h
        subst hc
        cases c' with
        | airdrop => exact h2.1
        | burn => exact absurd rfl hne
        | lock => exact h2.2
      · rw [if_neg h2] at h
        by_cases h3 : t.airdrop < t.lock ∧ t.burn < t.lock
        · rw [if_pos h3] at h
          have hc := Option.some.inj h
          subst hc
          cases c' with
          | airdrop => exact h3.1
          | burn => exact h3.2
          | lock => exact absurd rfl hne
        · rw [if_neg h3] at h
          cases h

theorem tie_at_top_nothing_happens (t : Tally) (total quorumBps : Nat) (a b : Choice)
    (hab : a ≠ b) (htie : t.get a = t.get b) (htop : ∀ c, t.get c ≤ t.get a) :
    decide t total quorumBps = none := by
  cases hd : decide t total quorumBps with
  | none => rfl
  | some c =>
    exfalso
    have hw := winner_is_strictly_heaviest t total quorumBps c hd
    by_cases hca : c = a
    · rw [hca] at hw
      have hlt := hw b (Ne.symm hab)
      omega
    · have hlt := hw a (fun e => hca e.symm)
      have hle := htop c
      omega

/-! ## 4. tallying: every vote counts its snapshot weight, once, for one option -/

def addVote (t : Tally) (w : Nat) : Choice → Tally
  | .airdrop => { t with airdrop := t.airdrop + w }
  | .burn => { t with burn := t.burn + w }
  | .lock => { t with lock := t.lock + w }

/-- JS `tally`: each recorded vote adds the voter's snapshot weight (0 if they weren't in the snapshot) -/
def tallyOf {α : Type} (weight : α → Nat) : List (α × Choice) → Tally
  | [] => ⟨0, 0, 0⟩
  | (v, c) :: rest => addVote (tallyOf weight rest) (weight v) c

def sumWeights {α : Type} (weight : α → Nat) : List (α × Choice) → Nat
  | [] => 0
  | (v, _) :: rest => weight v + sumWeights weight rest

theorem voted_is_sum_of_voter_weights {α : Type} (weight : α → Nat) :
    ∀ votes : List (α × Choice), (tallyOf weight votes).voted = sumWeights weight votes
  | [] => rfl
  | (v, c) :: rest => by
    have ih := voted_is_sum_of_voter_weights weight rest
    cases c <;> simp only [tallyOf, sumWeights, addVote, Tally.voted] at ih ⊢ <;> omega

theorem not_in_snapshot_changes_nothing {α : Type} (weight : α → Nat) (v : α) (c : Choice)
    (rest : List (α × Choice)) (h : weight v = 0) :
    tallyOf weight ((v, c) :: rest) = tallyOf weight rest := by
  cases c <;> simp [tallyOf, addVote, h]

theorem vote_adds_only_to_its_option {α : Type} (weight : α → Nat) (v : α) (c c' : Choice)
    (rest : List (α × Choice)) :
    (tallyOf weight ((v, c) :: rest)).get c' =
      (tallyOf weight rest).get c' + (if c' = c then weight v else 0) := by
  cases c <;> cases c' <;> simp [tallyOf, addVote, Tally.get]

/-! ## 5. round budget -/

/-- JS `openRound`: budget = wallet * roundBps / 10000, optionally capped (cap 0 = no cap) -/
def roundBudget (wallet roundBps cap : Nat) : Nat :=
  if cap = 0 then wallet * roundBps / 10000 else min (wallet * roundBps / 10000) cap

/-- the server clamps GOV_ROUND_PCT to at most 25% (2500 basis points) -/
theorem budget_at_most_a_quarter (wallet roundBps cap : Nat) (h : roundBps ≤ 2500) :
    roundBudget wallet roundBps cap ≤ wallet / 4 := by
  have h1 : wallet * roundBps ≤ wallet * 2500 := Nat.mul_le_mul_left wallet h
  have h2 : wallet * roundBps / 10000 ≤ wallet * 2500 / 10000 := Nat.div_le_div_right h1
  generalize wallet * roundBps = x at h2
  unfold roundBudget
  split <;> omega

theorem budget_never_more_than_wallet (wallet roundBps cap : Nat) (h : roundBps ≤ 2500) :
    roundBudget wallet roundBps cap ≤ wallet := by
  have := budget_at_most_a_quarter wallet roundBps cap h
  omega

/-! ## 6. airdrop claims against a round budget -/

/-- JS `claim`: spent += amount; if that passes the budget, pay only what's left -/
def pay (budget spent amount : Nat) : Nat := if budget < spent + amount then budget - spent else amount
def step (budget spent amount : Nat) : Nat := if budget < spent + amount then budget else spent + amount

def spentAfter (budget : Nat) : Nat → List Nat → Nat
  | s, [] => s
  | s, a :: as => spentAfter budget (step budget s a) as

def paidAfter (budget : Nat) : Nat → List Nat → Nat
  | _, [] => 0
  | s, a :: as => pay budget s a + paidAfter budget (step budget s a) as

theorem claim_never_pays_more_than_its_amount (budget spent amount : Nat) :
    pay budget spent amount ≤ amount := by
  unfold pay
  split <;> omega

theorem step_stays_within_budget (budget spent amount : Nat) (h : spent ≤ budget) :
    step budget spent amount ≤ budget := by
  unfold step
  split <;> omega

theorem spent_stays_within_budget (budget : Nat) :
    ∀ (claims : List Nat) (s : Nat), s ≤ budget → spentAfter budget s claims ≤ budget
  | [], _, h => h
  | a :: as, s, h => spent_stays_within_budget budget as (step budget s a) (step_stays_within_budget budget s a h)

theorem paid_plus_start_is_spent (budget : Nat) :
    ∀ (claims : List Nat) (s : Nat), s ≤ budget →
      paidAfter budget s claims + s = spentAfter budget s claims
  | [], s, _ => by simp [paidAfter, spentAfter]
  | a :: as, s, h => by
    have ih := paid_plus_start_is_spent budget as (step budget s a) (step_stays_within_budget budget s a h)
    by_cases hc : budget < s + a
    · have e1 : step budget s a = budget := by simp [step, hc]
      have e2 : pay budget s a = budget - s := by simp [pay, hc]
      rw [e1] at ih
      simp only [paidAfter, spentAfter]
      rw [e1, e2]
      omega
    · have e1 : step budget s a = s + a := by simp [step, hc]
      have e2 : pay budget s a = a := by simp [pay, hc]
      rw [e1] at ih
      simp only [paidAfter, spentAfter]
      rw [e1, e2]
      omega

/-- the headline: any sequence of claims, starting from nothing spent, pays out at most the budget -/
theorem airdrop_never_exceeds_budget (budget : Nat) (claims : List Nat) :
    paidAfter budget 0 claims ≤ budget := by
  have e := paid_plus_start_is_spent budget claims 0 (Nat.zero_le _)
  have le := spent_stays_within_budget budget claims 0 (Nat.zero_le _)
  omega

end Pode

-- every theorem above should rest only on lean's standard axioms (propext, Quot.sound, Classical.choice) or none
#print axioms Pode.below_quorum_nothing_happens
#print axioms Pode.winner_is_strictly_heaviest
#print axioms Pode.tie_at_top_nothing_happens
#print axioms Pode.voted_is_sum_of_voter_weights
#print axioms Pode.not_in_snapshot_changes_nothing
#print axioms Pode.budget_at_most_a_quarter
#print axioms Pode.airdrop_never_exceeds_budget
