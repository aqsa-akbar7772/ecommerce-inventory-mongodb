@echo off
REM Runs every script in order on Windows and saves the output in results\
cd /d "%~dp0"
if not exist results mkdir results
for %%s in (01_create_collections 02_insert_sample_data 03_crud_operations 04_advanced_queries 05_aggregation_reports 06_indexes_and_explain 07_testing 08_export_sample_data) do (
  echo ^>^>^> %%s
  mongosh "mongodb://127.0.0.1:27017" --quiet scripts\%%s.js > results\%%s.txt
  type results\%%s.txt
)
echo Done. Outputs are in results\
pause
