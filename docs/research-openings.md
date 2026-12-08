# Research openings

The Research guide links to a filterable board built from the Pitt SCI research directory and the ADMT Lab FAQ. It preserves the source's descriptions of funding and deadlines and links to the original application instructions.

The daily [refresh workflow](https://github.com/pittcsc/pittcs-wiki/actions/workflows/research-openings.yml) writes a public snapshot to the dedicated `research-openings-data` branch. The board uses the bundled data until it can load a newer snapshot. If a source or its layout changes, the workflow fails before publishing and the last successful snapshot stays available.

Use **Run workflow** on the default branch for an immediate check. To run the parser locally:

```sh
python3 -m unittest discover -s scripts/research-openings -v
python3 scripts/research-openings/refresh.py --output /tmp/pitt-research-openings.json
```
