"""Read only the source inputs and lookup ranges; never save the workbook."""
import argparse
import hashlib
import json
from pathlib import Path

import openpyxl


def extract(path):
    source = openpyxl.load_workbook(path, read_only=True, data_only=False)
    cached = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        sheet = source['Match History']
        values = cached['Match History']
        headers = ['Status', 'You', 'Enemy', 'You score', 'Enemy score', 'Crit Op',
                   'Crit Op Score', 'Tac op', 'Tac Op Score', 'Kill Op Score', 'Primary', 'Primary Score']
        if [str(sheet.cell(1, c).value).strip() for c in range(1, 13)] != headers:
            raise ValueError('Unexpected Match History headers')
        rows = []
        input_columns = [2, 3, 5, 6, 7, 8, 9, 10, 11]
        for row in sheet.iter_rows(min_row=2, max_col=12):
            inputs = [row[c - 1] for c in input_columns]
            if all(cell.value is None for cell in inputs):
                continue  # Ignore the unused calculated-row scaffolding.
            if any(cell.value is None or cell.data_type == 'f' for cell in inputs):
                raise ValueError(f'Incomplete or calculated input in row {row[0].row}')
            number = row[0].row
            rows.append({'sourceRow': number,
                         'cells': {cell.coordinate: cell.value for cell in row},
                         'values': [values.cell(number, c).value for c in range(1, 13)]})
        lookups = {}
        for kind, ranges in {'team': ['N3:N46', 'R3:R46'], 'tacOp': ['G2:G13'],
                             'critOp': ['K2:K10'], 'primary': ['A2:A4']}.items():
            lookups[kind] = [{'cell': cell.coordinate, 'value': cell.value}
                             for area in ranges for row in source['Sheet2'][area] for cell in row]
        return {'sourceLabel': path.name, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
                'sheet': 'Match History', 'rows': rows, 'lookups': lookups}
    finally:
        source.close()
        cached.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('workbook', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    result = extract(args.workbook)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'Extracted {len(result["rows"])} matches; Stats and pivot summaries were not read.')
