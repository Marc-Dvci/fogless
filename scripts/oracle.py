"""Generate or check independently optimized assignments using OR-Tools CP-SAT."""
import argparse
import json
import random
from pathlib import Path

from ortools.sat.python import cp_model

from make_pack import write

ROLES = ("Top", "Jungle", "Mid", "Bot", "Support")
TAGS = ("Engage", "Frontline", "Sustained damage", "Peel", "Poke", "Pick")


def cases(catalog):
    rng = random.Random(2610)
    for index in range(32):
        names = rng.sample(catalog, 12 if index % 8 == 0 else 28)
        pools = {}
        for role in ROLES:
            size = rng.randint(8, 11)
            pools[role] = [{
                "champion": champion, "comfort": rng.randrange(3), "tags": rng.sample(TAGS, rng.randint(0, 3)),
                "excluded": rng.random() < 0.13,
            } for champion in rng.sample(names, size)]
        filed = {role: options[0]["champion"] for role, options in pools.items()}
        reserves = [
            {"game": 2, "role": "Support", "champion": pools["Support"][1]["champion"], "protected": True},
            {"game": 3, "role": "Jungle", "champion": pools["Jungle"][1]["champion"], "protected": index % 3 == 0},
        ]
        disabled = rng.sample(names, rng.randint(0, len(names) // 3))
        bans, picks = [], []
        if index % 3 == 0:
            available = [champion for champion in names if champion not in disabled]
            bans = rng.sample(available, 6)
            picks = rng.sample([champion for champion in available if champion not in bans], min(3, len(available) - 6))
        yield {
            "id": index, "disabled": disabled, "bans": bans, "picks": picks,
            "plan": {
                "team": "home", "targetGame": 1, "opener": filed["Support"], "filed": filed,
                "pools": pools, "needs": rng.sample(TAGS, rng.randint(0, 4)), "reserves": reserves,
            },
        }


def oracle(case, spend):
    plan = case["plan"]
    reserves = plan["reserves"]
    current = set(case["disabled"] + case["bans"] + case["picks"][1:])
    later = set(case["disabled"] + case["picks"])
    forced = set(case["picks"][:1])
    if spend:
        forced.add(reserves[0]["champion"])
    slots = [{"role": role, "champion": plan["filed"][role], "game": 1, "protected": False} for role in ROLES] + reserves
    model = cp_model.CpModel()
    champions, locked, capabilities = {}, {}, {}
    edits, comfort = [], []
    for number, slot in enumerate(slots):
        role = slot["role"]
        roster = plan["pools"][role]
        previous = next(row["comfort"] for row in roster if row["champion"] == slot["champion"])
        choices = []
        for row in roster:
            champion = row["champion"]
            used = slot["game"] == 1
            if row["excluded"] or champion in (current if used else later):
                continue
            if slot["protected"] and champion != slot["champion"] and not (spend and slot is reserves[0]):
                continue
            variable = model.new_bool_var(f"{number}:{champion}")
            choices.append(variable)
            champions.setdefault(champion, []).append(variable)
            if used:
                locked.setdefault(champion, []).append(variable)
                for tag in row["tags"]:
                    capabilities.setdefault(tag, []).append(variable)
            if champion != slot["champion"]:
                edits.append(variable)
            comfort.append(max(0, previous - row["comfort"]) * variable)
        model.add_exactly_one(choices)
    for group in champions.values():
        model.add_at_most_one(group)
    for champion in forced:
        model.add_exactly_one(locked.get(champion, []))
    for capability in plan["needs"]:
        model.add_bool_or(capabilities.get(capability, []))
    weight = 2 * len(slots) + 1
    model.minimize(weight * sum(edits) + sum(comfort))
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.max_time_in_seconds = 3.0
    status = solver.solve(model)
    if status == cp_model.INFEASIBLE:
        return None
    if status != cp_model.OPTIMAL:
        raise RuntimeError(f"Case {case['id']}: {solver.status_name(status)}")
    return list(divmod(round(solver.objective_value), weight))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    catalog = json.loads(Path("src/data/catalog.json").read_text(encoding="utf-8"))
    fixture = [{**case, "expected": {"keep": oracle(case, False), "spend": oracle(case, True)}} for case in cases(catalog)]
    path = Path("tests/fixtures/oracle.json")
    if args.check:
        if json.loads(path.read_text(encoding="utf-8")) != fixture:
            raise RuntimeError("The CP-SAT audit differs from the committed fixture")
    else:
        write(path, fixture)
    feasible = sum(value is not None for case in fixture for value in case["expected"].values())
    print(f"{2 * len(fixture)} proven CP-SAT cases, {feasible} feasible and {2 * len(fixture) - feasible} infeasible")


if __name__ == "__main__":
    main()
