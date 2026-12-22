/-
  Pode's council rules, machine-checked in Lean 4 (core only, no extra libraries).

  This file models the rules in pode's server code (api/_gov.js and api/_airdrop.js) and proves
  properties about them. The server's JavaScript is tested against this same model on 50,000
  random cases per rule (tests/rulestest.mjs). What is NOT covered here: the server, the database,
  the network, signatures, the solana programs pode calls, or whether a voter is a real person.

  What is proven:
    1. no votes, or turnout below what's needed, means nothing happens
    2. a winner is on the round's ballot and has strictly more than every other option on it
    3. a tie at the top means nothing happens
    4. each vote adds exactly the voter's weight to exactly one option, and turnout is the sum
       of those weights; a voter with no weight changes nothing
    5. one-vote-per-person rounds: every voter counts exactly 1, so turnout is the number of voters
    6. open-door rounds, checked at close: nobody counts for more than they voted with or more
       than they hold at close, so PODE moved between wallets mid-round is only counted once
    7. a round's budget, plus anything rolled over from earlier rounds, is never more than a
       quarter of pode's wallet
    8. airdrop claims, in any order and any amounts, never pay out more than the round's budget,
       and no single claim pays more than its computed amount
-/
namespace Pode

/-! ## the ballot -/

/-- every option the council knows (JS: CHOICES). a round's ballot is a list of some of them. -/
inductive Choice where
  | airdrop | burn | lock | lp | keep | beanback | mainpool | drip | bounty
  deriving DecidableEq, Repr

/-! ## 1-3. deciding a round -/

/-- `c` beats every other option on the ballot -/
def beatsAll (t : Choice → Nat) (ballot : List Choice) (c : Choice) : Bool :=
  ballot.all (fun c' => c' == c || Nat.blt (t c') (t c))

/-- JS `decide`: no votes or below what's needed: nothing. otherwise the option on the ballot with
    strictly the most wins; if the top is shared, nothing.
    `need` is `total * quorumBps / 10000` in wallet rounds and the voter count in question rounds. -/
def outcome (t : Choice → Nat) (ballot : List Choice) (voted need : Nat) : Option Choice :=
  if voted = 0 ∨ voted < need then none else ballot.find? (beatsAll t ballot)

/-- wallet rounds: the quorum is a share of all the weight that could vote -/
def walletNeed (total quorumBps : Nat) : Nat := total * quorumBps / 10000

theorem no_votes_nothing_happens (t : Choice → Nat) (ballot : List Choice) (need : Nat) :
    outcome t ballot 0 need = none := by
  simp [outcome]

theorem below_quorum_nothing_happens (t : Choice → Nat) (ballot : List Choice) (voted need : Nat)
    (h : voted < need) : outcome t ballot voted need = none := by
  simp [outcome, h]

/-- question rounds: fewer voters than the quorum (GOV_QUORUM_VOTERS) means nothing happens -/
theorem too_few_voters_nothing_happens (t : Choice → Nat) (ballot : List Choice) (voters quorumVoters : Nat)
    (h : voters < quorumVoters) : outcome t ballot voters quorumVoters = none :=
  below_quorum_nothing_happens t ballot voters quorumVoters h

theorem winner_is_on_the_ballot (t : Choice → Nat) (ballot : List Choice) (voted need : Nat) (c : Choice)
    (h : outcome t ballot voted need = some c) : c ∈ ballot := by
  unfold outcome at h
  split at h
  · cases h
  · exact List.mem_of_find?_eq_some h

theorem winner_is_strictly_heaviest (t : Choice → Nat) (ballot : List Choice) (voted need : Nat) (c : Choice)
    (h : outcome t ballot voted need = some c) : ∀ c' ∈ ballot, c' ≠ c → t c' < t c := by
  intro c' hm hne
  unfold outcome at h
  split at h
  · cases h
  · have hp : beatsAll t ballot c = true := List.find?_some h
    unfold beatsAll at hp
    have hc' := (List.all_eq_true.mp hp) c' hm
    have hneq : (c' == c) = false := by simp [hne]
    rw [hneq, Bool.false_or] at hc'
    exact Nat.le_of_ble_eq_true hc'

theorem tie_at_top_nothing_happens (t : Choice → Nat) (ballot : List Choice) (voted need : Nat)
    (a b : Choice) (ha : a ∈ ballot) (hb : b ∈ ballot) (hab : a ≠ b) (htie : t a = t b)
    (htop : ∀ c ∈ ballot, t c ≤ t a) : outcome t ballot voted need = none := by
  cases hd : outcome t ballot voted need with
  | none => rfl
  | some c =>
    exfalso
    have hw := winner_is_strictly_heaviest t ballot voted need c hd
    have hc := winner_is_on_the_ballot t ballot voted need c hd
    by_cases hca : c = a
    · subst hca
      have := hw b hb (Ne.symm hab)
      omega
    · have h1 := hw a ha (fun e => hca e.symm)
      have h2 := htop c hc
      omega

/-! ## 4. tallying: every vote counts its weight, once, for one option -/

/-- JS `tally`: each recorded vote adds the voter's weight to its option -/
def tallyOf {α : Type} (weight : α → Nat) : List (α × Choice) → Choice → Nat
  | [], _ => 0
  | (v, c) :: rest, c' => (if c' = c then weight v else 0) + tallyOf weight rest c'

def sumWeights {α : Type} (weight : α → Nat) : List (α × Choice) → Nat
  | [] => 0
  | (v, _) :: rest => weight v + sumWeights weight rest

/-- JS `voted`: the sum of every option's total -/
def votedOf (t : Choice → Nat) : Nat :=
  t .airdrop + t .burn + t .lock + t .lp + t .keep + t .beanback + t .mainpool + t .drip + t .bounty

theorem voted_is_sum_of_voter_weights {α : Type} (weight : α → Nat) :
    ∀ votes : List (α × Choice), votedOf (tallyOf weight votes) = sumWeights weight votes
  | [] => rfl
  | (v, c) :: rest => by
    have ih := voted_is_sum_of_voter_weights weight rest
    unfold votedOf at ih ⊢
    cases c <;> simp only [tallyOf, sumWeights] <;> simp <;> omega

theorem vote_adds_only_to_its_option {α : Type} (weight : α → Nat) (v : α) (c c' : Choice)
    (rest : List (α × Choice)) :
    tallyOf weight ((v, c) :: rest) c' = tallyOf weight rest c' + (if c' = c then weight v else 0) := by
  simp only [tallyOf]
  omega

theorem not_in_snapshot_changes_nothing {α : Type} (weight : α → Nat) (v : α) (c : Choice)
    (rest : List (α × Choice)) (h : weight v = 0) :
    tallyOf weight ((v, c) :: rest) = tallyOf weight rest := by
  funext c'
  simp [tallyOf, h]

/-! ## 5. one vote per person (question rounds) -/

/-- in a question round every voter weighs 1 (votes are kept one per voter, keyed by a voter tag) -/
theorem question_round_turnout_is_voter_count {α : Type} :
    ∀ votes : List (α × Choice), votedOf (tallyOf (fun _ => 1) votes) = votes.length := by
  intro votes
  rw [voted_is_sum_of_voter_weights]
  induction votes with
  | nil => rfl
  | cons p rest ih => obtain ⟨v, c⟩ := p; simp only [sumWeights, List.length_cons]; omega

theorem question_round_one_vote_each {α : Type} (votes : List (α × Choice)) (c : Choice) :
    tallyOf (fun _ => 1) votes c ≤ votes.length := by
  induction votes with
  | nil => simp [tallyOf]
  | cons p rest ih => obtain ⟨v, c0⟩ := p; simp only [tallyOf, List.length_cons]; split <;> omega

/-! ## 6. open-door rounds, checked at close -/

/-- JS `closeWeights`: what each voter finally counts for is the smaller of the weight they voted
    with and what they hold at close -/
def closeWeight {α : Type} (fixed live : α → Nat) (v : α) : Nat := min (fixed v) (live v)

def sumOver {α : Type} (f : α → Nat) : List α → Nat
  | [] => 0
  | v :: rest => f v + sumOver f rest

theorem close_weight_at_most_what_they_hold {α : Type} (fixed live : α → Nat) (v : α) :
    closeWeight fixed live v ≤ live v := Nat.min_le_right _ _

theorem close_weight_at_most_what_they_voted_with {α : Type} (fixed live : α → Nat) (v : α) :
    closeWeight fixed live v ≤ fixed v := Nat.min_le_left _ _

theorem close_total_at_most_held_at_close {α : Type} (fixed live : α → Nat) :
    ∀ voters : List α, sumOver (closeWeight fixed live) voters ≤ sumOver live voters
  | [] => Nat.le_refl _
  | v :: rest => by
    have ih := close_total_at_most_held_at_close fixed live rest
    have h := close_weight_at_most_what_they_hold fixed live v
    simp only [sumOver]
    omega

/-- the double vote it stops: one bag of PODE votes from wallet a, moves to wallet b and votes again.
    at close the two wallets together hold the bag once, so together they count for it at most once. -/
theorem moved_tokens_count_once {α : Type} (fixed live : α → Nat) (a b : α) (bag : Nat)
    (hheld : live a + live b ≤ bag) :
    closeWeight fixed live a + closeWeight fixed live b ≤ bag := by
  have ha := close_weight_at_most_what_they_hold fixed live a
  have hb := close_weight_at_most_what_they_hold fixed live b
  omega

/-! ## 7. round budget -/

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

/-- JS `openRound`: PODE rolled over from earlier rounds (keep, unclaimed prizes) joins the budget,
    but only up to a quarter of the wallet -/
def carried (budget carry wallet : Nat) : Nat :=
  if carry = 0 then 0
  else if wallet / 4 < budget + carry then (if budget < wallet / 4 then wallet / 4 - budget else 0)
  else carry

theorem budget_with_rollover_at_most_a_quarter (wallet roundBps cap carry : Nat) (h : roundBps ≤ 2500) :
    roundBudget wallet roundBps cap + carried (roundBudget wallet roundBps cap) carry wallet ≤ wallet / 4 := by
  have hb := budget_at_most_a_quarter wallet roundBps cap h
  generalize roundBudget wallet roundBps cap = b at hb ⊢
  unfold carried
  split
  · omega
  · split
    · split <;> omega
    · omega

theorem budget_never_more_than_wallet (wallet roundBps cap carry : Nat) (h : roundBps ≤ 2500) :
    roundBudget wallet roundBps cap + carried (roundBudget wallet roundBps cap) carry wallet ≤ wallet := by
  have := budget_with_rollover_at_most_a_quarter wallet roundBps cap carry h
  omega

/-! ## 8. airdrop claims against a round budget -/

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

theorem step_stays_within_budget (budget spent amount : Nat) :
    step budget spent amount ≤ budget := by
  unfold step
  split <;> omega

theorem spent_stays_within_budget (budget : Nat) :
    ∀ (claims : List Nat) (s : Nat), s ≤ budget → spentAfter budget s claims ≤ budget
  | [], _, h => h
  | a :: as, s, _ => spent_stays_within_budget budget as (step budget s a) (step_stays_within_budget budget s a)

theorem paid_plus_start_is_spent (budget : Nat) :
    ∀ (claims : List Nat) (s : Nat), s ≤ budget →
      paidAfter budget s claims + s = spentAfter budget s claims
  | [], s, _ => by simp [paidAfter, spentAfter]
  | a :: as, s, h => by
    have ih := paid_plus_start_is_spent budget as (step budget s a) (step_stays_within_budget budget s a)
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
#print axioms Pode.too_few_voters_nothing_happens
#print axioms Pode.winner_is_on_the_ballot
#print axioms Pode.winner_is_strictly_heaviest
#print axioms Pode.tie_at_top_nothing_happens
#print axioms Pode.voted_is_sum_of_voter_weights
#print axioms Pode.not_in_snapshot_changes_nothing
#print axioms Pode.question_round_turnout_is_voter_count
#print axioms Pode.question_round_one_vote_each
#print axioms Pode.close_total_at_most_held_at_close
#print axioms Pode.moved_tokens_count_once
#print axioms Pode.budget_with_rollover_at_most_a_quarter
#print axioms Pode.airdrop_never_exceeds_budget
