# AAQL — Simple Querying Service for AsyncAPI Descriptions with Semantic Web Extensions

Diploma Thesis — **Dimitrios Spanos**, School of Electrical and Computer
Engineering, Technical University of Crete, 2026.
Supervisor: **Prof. Euripides G. M. Petrakis**.

AAQL (AsyncAPI Query Language) is an SQL-like query language for searching in
**AsyncAPI** documents, together with a Web service that stores AsyncAPI
descriptions and executes AAQL queries over them. Metadata for each description
is stored in **MongoDB**; queries are translated into MongoDB aggregation
pipelines and executed on the metadata to avoid expensive join operations. The
service builds indexes to speed up queries, handles composite Schema objects, and
uses **reasoning** to support searching over semantic models (Schema.org)
referred to by AsyncAPI properties.

AAQL adapts the design of **OAQL2** (a query language for OpenAPI) to the
event-driven domain, introducing new tables such as *Broker*, *Channel*,
*Message* and *MessageContent*.

## Repository structure

```
A_Documents/          Thesis, paper, presentation, figures, results
  thesis/             thesis.tex + PDF
  paper/              AAQL_paper.tex (Elsevier journal-style manuscript)
  presentation/       AAQL_Presentation.pptx (35 slides)
  figures_src/        All figures in source form (standalone TikZ)
  results/            Experimental results (Excel) with charts

B_Code/               The system
  asyncapi-mongo-lab/ Node.js + MongoDB implementation
  INSTALL.md          Installation & run guide
```

## Quick start (code)

```bash
cd B_Code/asyncapi-mongo-lab
npm install
npm run setup-data      # generate & load test data + build indexes
npm start               # server at http://localhost:3000
```

Full instructions in [`B_Code/INSTALL.md`](B_Code/INSTALL.md).

Example AAQL query:

```sql
SELECT s.title, b.url
FROM Service s JOIN Broker b ON s
WHERE b.protocol = "mqtt"
```

## Highlights

- **12 virtual tables** mapping an AsyncAPI document to a queryable relational model.
- **SQL-like syntax** with `JOIN`, `GROUP BY`, `HAVING`, `ORDER BY` and semantic-annotation operators.
- **Four-step query translation** into a MongoDB aggregation pipeline, with an *early-match* optimisation that leverages 39 nested-path indexes.
- Support for both **AsyncAPI 2.x and 3.0**.
- Evaluated on **20,332** AsyncAPI descriptions: simple queries in under 200 ms, up to 6.3× index speedup.

## Requirements

- Node.js ≥ 16
- MongoDB ≥ 6.0

## License

The source code is released under the MIT License (see `B_Code/asyncapi-mongo-lab`).
The thesis text, paper and presentation are © 2026 Dimitrios Spanos.
