#!/usr/bin/env bash
# Runs every script in order and saves the output in results/
# Usage: ./run_all.sh  [mongodb-uri]      default: mongodb://127.0.0.1:27017
set -e
URI="${1:-mongodb://127.0.0.1:27017}"
cd "$(dirname "$0")"; mkdir -p results
for s in 01_create_collections 02_insert_sample_data 03_crud_operations 04_advanced_queries \
         05_aggregation_reports 06_indexes_and_explain 07_testing 08_export_sample_data; do
  echo ">>> $s"; mongosh "$URI" --quiet "scripts/$s.js" | tee "results/$s.txt"
done
echo "Done. Outputs are in results/"
